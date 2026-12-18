import path from "node:path";
import fs from "node:fs/promises";
import { STORAGE_BUCKETS } from "../lib/supabase";
import { concatWavFiles, convertAudio, modifyAudio, normalizeToWav, probeAudio, safeUnlinkMany, tempPath } from "../lib/ffmpeg";
import { createAudioAssetFromLocalFile, getAudioAssetById } from "../lib/storage";
import { createAudioJob, updateAudioJob } from "./audio-jobs.service";
import { generateSpeechToFile } from "./tts.service";
import { HttpError } from "../utils/http";

type ComposeItem =
  | { type: "upload"; uploadIndex: number }
  | { type: "asset"; assetId: string }
  | { type: "tts"; text: string; voice?: string; instructions?: string };

export async function composeAudioSequence(args: {
  files: Express.Multer.File[];
  manifest: ComposeItem[];
  survey_id?: string | null;
  question_id?: string | null;
  outputFormat?: "mp3" | "wav";
  normalizeLoudness?: boolean;
}) {
  if (!args.manifest.length) throw new HttpError(400, "La secuencia de audio esta vacia");
  const job = await createAudioJob({
    survey_id: args.survey_id ?? null,
    question_id: args.question_id ?? null,
    type: "merge_whatsapp",
    status: "processing",
    params: { mode: "compose", items: args.manifest.length, outputFormat: args.outputFormat ?? "mp3" },
  });

  const tempFiles: string[] = [];
  const normalizedFiles: string[] = [];
  let mergedWav: string | null = null;
  let finalOutput: string | null = null;
  const sourceAssetIds: string[] = [];

  try {
    await updateAudioJob(job.id, { status: "processing", started_at: new Date().toISOString() });
    const localInputs: string[] = [];

    for (let i = 0; i < args.manifest.length; i++) {
      const item = args.manifest[i];
      if (item.type === "upload") {
        const file = args.files[item.uploadIndex];
        if (!file) throw new HttpError(400, `Falta el archivo de audio en la posicion ${i + 1}`);
        tempFiles.push(file.path);
        localInputs.push(file.path);
      } else if (item.type === "asset") {
        const asset = await getAudioAssetById(item.assetId);
        if (!asset) throw new HttpError(404, `No se encontro un audio de la secuencia (${item.assetId})`);
        sourceAssetIds.push(asset.id);
        const dl = await downloadStorageAssetToTemp(asset.bucket, asset.storage_path);
        tempFiles.push(dl);
        localInputs.push(dl);
      } else if (item.type === "tts") {
        const text = (item.text || "").trim();
        if (!text) throw new HttpError(400, `La respuesta IA #${i + 1} esta vacia`);
        const generated = await generateSpeechToFile({ text, voice: item.voice, format: "mp3", instructions: item.instructions });
        tempFiles.push(generated.localPath);
        localInputs.push(generated.localPath);
      } else {
        throw new HttpError(400, "Tipo de elemento invalido en la secuencia");
      }
    }

    if (localInputs.length < 1) throw new HttpError(400, "No hay audios para componer");

    for (let i = 0; i < localInputs.length; i++) {
      const normalized = tempPath("wav", `compose-${i + 1}`);
      await normalizeToWav(localInputs[i], normalized);
      normalizedFiles.push(normalized);
    }

    mergedWav = tempPath("wav", "compose-merged");
    await concatWavFiles(normalizedFiles, mergedWav);

    const outputFormat = args.outputFormat ?? "mp3";
    finalOutput = tempPath(outputFormat, "compose-final");
    if (args.normalizeLoudness ?? true) {
      await modifyAudio(mergedWav, finalOutput, { normalizeLoudness: true, outputFormat });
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
      source_audio_ids: sourceAssetIds,
      storagePrefix: "composed",
      metadata: { mode: "compose", items: args.manifest.length, output_format: outputFormat },
      contentType: outputFormat === "wav" ? "audio/wav" : "audio/mpeg",
    });

    const done = await updateAudioJob(job.id, {
      status: "completed",
      input_asset_ids: sourceAssetIds,
      output_asset_id: mergedAsset.id,
      completed_at: new Date().toISOString(),
      result: { merged_asset_id: mergedAsset.id },
    });

    return { job: done, merged_asset: mergedAsset };
  } catch (err) {
    await updateAudioJob(job.id, {
      status: "failed",
      error_message: err instanceof Error ? err.message : String(err),
      completed_at: new Date().toISOString(),
    });
    throw err;
  } finally {
    await safeUnlinkMany([...tempFiles, ...normalizedFiles, mergedWav, finalOutput]);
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
