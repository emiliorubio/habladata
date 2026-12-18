import path from "node:path";
import fs from "node:fs/promises";
import { STORAGE_BUCKETS } from "../lib/supabase";
import {
  concatWavFiles,
  convertAudio,
  generateSilenceWav,
  modifyAudio,
  normalizeToWav,
  probeAudio,
  safeUnlinkMany,
  tempPath,
} from "../lib/ffmpeg";
import { createAudioAssetFromLocalFile, getAudioAssetById } from "../lib/storage";
import { createAudioJob, updateAudioJob } from "./audio-jobs.service";
import { generateSpeechToFile } from "./tts.service";
import { AudioAssetRecord } from "../types/domain";
import { HttpError } from "../utils/http";

export async function createTtsAudio(args: {
  text: string;
  survey_id?: string | null;
  question_id?: string | null;
  response_id?: string | null;
  voice?: string;
  model?: string;
  format?: "mp3" | "wav";
  speed?: number;
  instructions?: string;
}) {
  const job = await createAudioJob({
    survey_id: args.survey_id ?? null,
    question_id: args.question_id ?? null,
    response_id: args.response_id ?? null,
    type: "tts",
    status: "processing",
    params: {
      voice: args.voice ?? null,
      model: args.model ?? null,
      format: args.format ?? null,
      speed: args.speed ?? null,
      text_length: args.text.length,
    },
  });

  let localPath: string | null = null;
  try {
    await updateAudioJob(job.id, { status: "processing", started_at: new Date().toISOString() });
    const generated = await generateSpeechToFile({
      text: args.text,
      voice: args.voice,
      model: args.model,
      format: args.format,
      speed: args.speed,
      instructions: args.instructions,
    });
    localPath = generated.localPath;

    const asset = await createAudioAssetFromLocalFile({
      localPath,
      bucket: STORAGE_BUCKETS.voices,
      kind: "tts",
      provider: generated.provider,
      survey_id: args.survey_id ?? null,
      question_id: args.question_id ?? null,
      response_id: args.response_id ?? null,
      source_text: args.text,
      storagePrefix: "tts",
      metadata: { model: generated.model, voice: generated.voice, format: generated.format },
      contentType: generated.mimeType,
    });

    const done = await updateAudioJob(job.id, {
      status: "completed",
      output_asset_id: asset.id,
      completed_at: new Date().toISOString(),
      result: { asset_id: asset.id, provider: generated.provider },
    });

    return { job: done, asset };
  } catch (err) {
    await updateAudioJob(job.id, {
      status: "failed",
      error_message: err instanceof Error ? err.message : String(err),
      completed_at: new Date().toISOString(),
    });
    throw err;
  } finally {
    await safeUnlinkMany([localPath]);
  }
}

export async function mergeWhatsappAudios(args: {
  files: Express.Multer.File[];
  survey_id?: string | null;
  question_id?: string | null;
  response_id?: string | null;
  outputFormat?: "mp3" | "wav";
  normalizeLoudness?: boolean;
}) {
  if (!args.files.length) throw new HttpError(400, "Debes subir al menos 2 audios para unir", { min: 2 });
  if (args.files.length < 2) throw new HttpError(400, "Debes subir al menos 2 audios para unir");

  const job = await createAudioJob({
    survey_id: args.survey_id ?? null,
    question_id: args.question_id ?? null,
    response_id: args.response_id ?? null,
    type: "merge_whatsapp",
    status: "processing",
    params: {
      file_count: args.files.length,
      output_format: args.outputFormat ?? "mp3",
      normalize_loudness: args.normalizeLoudness ?? true,
      filenames: args.files.map((f) => f.originalname),
    },
  });

  const tempFiles: string[] = [];
  const normalizedFiles: string[] = [];
  let mergedWav: string | null = null;
  let finalOutput: string | null = null;
  const rawAssets: AudioAssetRecord[] = [];

  try {
    await updateAudioJob(job.id, { status: "processing", started_at: new Date().toISOString() });

    // 1) Save raw uploads as assets (optional but useful for traceability)
    for (const file of args.files) {
      tempFiles.push(file.path);
      const rawAsset = await createAudioAssetFromLocalFile({
        localPath: file.path,
        bucket: STORAGE_BUCKETS.whatsapp,
        kind: "whatsapp_raw",
        provider: "whatsapp-upload",
        survey_id: args.survey_id ?? null,
        question_id: args.question_id ?? null,
        response_id: args.response_id ?? null,
        storagePrefix: "whatsapp-raw",
        metadata: { originalname: file.originalname, mimetype: file.mimetype, size: file.size },
        contentType: file.mimetype || undefined,
      });
      rawAssets.push(rawAsset);
    }

    // 2) Normalize each input to same wav format (fixes codec/sample-rate/channel mismatch)
    for (let i = 0; i < args.files.length; i++) {
      const normalized = tempPath("wav", `norm-${i + 1}`);
      await normalizeToWav(args.files[i].path, normalized);
      normalizedFiles.push(normalized);
    }

    // 3) Concatenate
    mergedWav = tempPath("wav", "merged");
    await concatWavFiles(normalizedFiles, mergedWav);

    // 4) Optional loudness normalization / format conversion
    const outputFormat = args.outputFormat ?? "mp3";
    finalOutput = tempPath(outputFormat, "merged-final");
    if (args.normalizeLoudness ?? true) {
      await modifyAudio(mergedWav, finalOutput, {
        normalizeLoudness: true,
        outputFormat,
      });
    } else {
      await convertAudio(mergedWav, finalOutput, outputFormat);
    }

    const mergedAsset = await createAudioAssetFromLocalFile({
      localPath: finalOutput,
      bucket: STORAGE_BUCKETS.processed,
      kind: "merged",
      provider: "ffmpeg",
      survey_id: args.survey_id ?? null,
      question_id: args.question_id ?? null,
      response_id: args.response_id ?? null,
      source_audio_ids: rawAssets.map((a) => a.id),
      storagePrefix: "merged",
      metadata: {
        input_count: args.files.length,
        output_format: outputFormat,
        normalized_loudness: args.normalizeLoudness ?? true,
      },
      contentType: outputFormat === "wav" ? "audio/wav" : "audio/mpeg",
    });

    const done = await updateAudioJob(job.id, {
      status: "completed",
      input_asset_ids: rawAssets.map((a) => a.id),
      output_asset_id: mergedAsset.id,
      completed_at: new Date().toISOString(),
      result: { merged_asset_id: mergedAsset.id, raw_asset_ids: rawAssets.map((a) => a.id) },
    });

    return { job: done, merged_asset: mergedAsset, raw_assets: rawAssets };
  } catch (err) {
    await updateAudioJob(job.id, {
      status: "failed",
      error_message: err instanceof Error ? err.message : String(err),
      completed_at: new Date().toISOString(),
      input_asset_ids: rawAssets.map((a) => a.id),
    });
    throw err;
  } finally {
    await safeUnlinkMany([...tempFiles, ...normalizedFiles, mergedWav, finalOutput]);
  }
}

export async function modifyExistingAudio(args: {
  file?: Express.Multer.File;
  source_asset_id?: string;
  survey_id?: string | null;
  question_id?: string | null;
  response_id?: string | null;
  startSec?: number;
  endSec?: number;
  volumeDb?: number;
  normalizeLoudness?: boolean;
  speed?: number;
  silenceStartSec?: number;
  silenceEndSec?: number;
  outputFormat?: "mp3" | "wav";
}) {
  if (!args.file && !args.source_asset_id) {
    throw new HttpError(400, "Debes enviar un archivo (file) o source_asset_id");
  }
  if (typeof args.startSec === "number" && typeof args.endSec === "number" && args.endSec <= args.startSec) {
    throw new HttpError(400, "endSec debe ser mayor que startSec");
  }
  if (typeof args.speed === "number" && (args.speed < 0.25 || args.speed > 4)) {
    throw new HttpError(400, "speed debe estar entre 0.25 y 4.0");
  }

  const job = await createAudioJob({
    survey_id: args.survey_id ?? null,
    question_id: args.question_id ?? null,
    response_id: args.response_id ?? null,
    type: "modify_audio",
    status: "processing",
    input_asset_ids: args.source_asset_id ? [args.source_asset_id] : [],
    params: {
      startSec: args.startSec ?? null,
      endSec: args.endSec ?? null,
      volumeDb: args.volumeDb ?? null,
      normalizeLoudness: args.normalizeLoudness ?? false,
      speed: args.speed ?? 1,
      silenceStartSec: args.silenceStartSec ?? 0,
      silenceEndSec: args.silenceEndSec ?? 0,
      outputFormat: args.outputFormat ?? "mp3",
      source_asset_id: args.source_asset_id ?? null,
    },
  });

  const tempFiles: string[] = [];
  let sourceLocalPath: string | null = args.file?.path ?? null;
  let workingInput = sourceLocalPath;
  let modifiedPath: string | null = null;
  let finalPath: string | null = null;
  let startSilencePath: string | null = null;
  let endSilencePath: string | null = null;
  let downloadedSource: string | null = null;

  try {
    await updateAudioJob(job.id, { status: "processing", started_at: new Date().toISOString() });

    if (args.file) tempFiles.push(args.file.path);

    // Resolve source from storage asset if needed
    if (!workingInput && args.source_asset_id) {
      const sourceAsset = await getAudioAssetById(args.source_asset_id);
      if (!sourceAsset) throw new HttpError(404, "source_asset_id no encontrado");
      downloadedSource = await downloadStorageAssetToTemp(sourceAsset.bucket, sourceAsset.storage_path);
      tempFiles.push(downloadedSource);
      workingInput = downloadedSource;
    }

    if (!workingInput) throw new HttpError(400, "No se pudo resolver el audio de origen");

    const outputFormat = args.outputFormat ?? "mp3";
    modifiedPath = tempPath(outputFormat, "modified");
    await modifyAudio(workingInput, modifiedPath, {
      startSec: args.startSec,
      endSec: args.endSec,
      volumeDb: args.volumeDb,
      normalizeLoudness: args.normalizeLoudness,
      speed: args.speed,
      silenceStartSec: args.silenceStartSec,
      outputFormat,
    });

    // Add end silence by concatenation if requested (more reliable than apad duration hacks)
    finalPath = modifiedPath;
    const padStart = args.silenceStartSec && args.silenceStartSec > 0 ? 0 : 0; // start already handled by adelay
    const padEnd = args.silenceEndSec && args.silenceEndSec > 0 ? args.silenceEndSec : 0;
    if (padEnd > 0) {
      // Normalize modified + silence segments and concat
      const normModified = tempPath("wav", "mod-norm");
      endSilencePath = tempPath("wav", "silence-end");
      const normSilence = tempPath("wav", "silence-end-norm");
      await generateSilenceWav(padEnd, endSilencePath);
      await normalizeToWav(modifiedPath, normModified);
      await normalizeToWav(endSilencePath, normSilence);
      const concatWav = tempPath("wav", "padded");
      await concatWavFiles([normModified, normSilence], concatWav);
      const converted = tempPath(outputFormat, "modified-padded");
      await convertAudio(concatWav, converted, outputFormat);
      tempFiles.push(normModified, normSilence, concatWav, modifiedPath, endSilencePath);
      finalPath = converted;
    }

    // If only start silence was requested, it's already in filter; no extra work.
    void padStart;

    const probe = await probeAudio(finalPath).catch(() => null);
    const modifiedAsset = await createAudioAssetFromLocalFile({
      localPath: finalPath,
      bucket: STORAGE_BUCKETS.processed,
      kind: "modified",
      provider: "ffmpeg",
      survey_id: args.survey_id ?? null,
      question_id: args.question_id ?? null,
      response_id: args.response_id ?? null,
      source_audio_ids: args.source_asset_id ? [args.source_asset_id] : [],
      storagePrefix: "modified",
      metadata: {
        transform: {
          startSec: args.startSec ?? null,
          endSec: args.endSec ?? null,
          volumeDb: args.volumeDb ?? null,
          normalizeLoudness: args.normalizeLoudness ?? false,
          speed: args.speed ?? 1,
          silenceStartSec: args.silenceStartSec ?? 0,
          silenceEndSec: args.silenceEndSec ?? 0,
          outputFormat,
        },
        probe,
      },
      contentType: outputFormat === "wav" ? "audio/wav" : "audio/mpeg",
    });

    const done = await updateAudioJob(job.id, {
      status: "completed",
      output_asset_id: modifiedAsset.id,
      completed_at: new Date().toISOString(),
      result: { modified_asset_id: modifiedAsset.id },
    });

    return { job: done, asset: modifiedAsset };
  } catch (err) {
    await updateAudioJob(job.id, {
      status: "failed",
      error_message: err instanceof Error ? err.message : String(err),
      completed_at: new Date().toISOString(),
    });
    throw err;
  } finally {
    const cleanup = [...tempFiles, startSilencePath, finalPath].filter(Boolean) as string[];
    // avoid deleting same path twice
    await safeUnlinkMany(Array.from(new Set(cleanup)));
  }
}

async function downloadStorageAssetToTemp(bucket: string, storagePath: string) {
  const { getSupabaseAdmin } = await import("../lib/supabase");
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage.from(bucket).download(storagePath);
  if (error || !data) {
    throw new Error(`No se pudo descargar el asset desde Storage (${bucket}/${storagePath}): ${error?.message ?? "sin datos"}`);
  }
  const arrayBuffer = await data.arrayBuffer();
  const ext = path.extname(storagePath) || ".bin";
  const target = tempPath(ext.replace(".", "") || "bin", "source");
  await fs.writeFile(target, Buffer.from(arrayBuffer));
  return target;
}
