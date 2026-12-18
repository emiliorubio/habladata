import ffmpeg from "fluent-ffmpeg";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { env } from "../config/env";

if (env.FFMPEG_PATH) {
  ffmpeg.setFfmpegPath(env.FFMPEG_PATH);
}
if (env.FFPROBE_PATH) {
  ffmpeg.setFfprobePath(env.FFPROBE_PATH);
}

export type AudioFormat = "mp3" | "wav";

export interface AudioProbeInfo {
  durationSeconds: number | null;
  sizeBytes: number | null;
  formatName?: string;
}

export async function ensureDir(dirPath: string) {
  await fs.mkdir(dirPath, { recursive: true });
}

export function tempPath(ext: string, prefix = "audio") {
  const safeExt = ext.startsWith(".") ? ext : `.${ext}`;
  return path.join(env.uploadTempDirAbs, `${prefix}-${Date.now()}-${randomUUID()}${safeExt}`);
}

export async function fileExists(filePath: string) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function safeUnlink(filePath?: string | null) {
  if (!filePath) return;
  try {
    await fs.unlink(filePath);
  } catch {
    // ignore cleanup errors
  }
}

export async function safeUnlinkMany(paths: Array<string | undefined | null>) {
  await Promise.all(paths.map((p) => safeUnlink(p)));
}

export async function probeAudio(filePath: string): Promise<AudioProbeInfo> {
  const stat = await fs.stat(filePath).catch(() => null);
  const sizeBytes = stat?.size ?? null;

  return new Promise((resolve) => {
    ffmpeg.ffprobe(filePath, (err, data) => {
      if (err) {
        resolve({ durationSeconds: null, sizeBytes, formatName: undefined });
        return;
      }
      const durationRaw = data.format?.duration;
      const durationSeconds =
        typeof durationRaw === "number" && Number.isFinite(durationRaw)
          ? Math.round(durationRaw * 100) / 100
          : null;
      resolve({
        durationSeconds,
        sizeBytes: typeof data.format?.size === "number" ? Number(data.format.size) : sizeBytes,
        formatName: data.format?.format_name,
      });
    });
  });
}

export async function normalizeToWav(inputPath: string, outputPath: string): Promise<string> {
  await ensureDir(path.dirname(outputPath));
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .noVideo()
      .audioChannels(1)
      .audioFrequency(44100)
      .audioCodec("pcm_s16le")
      .format("wav")
      .on("error", (err) => reject(new Error(`Error normalizando audio (${path.basename(inputPath)}): ${err.message}`)))
      .on("end", () => resolve(outputPath))
      .save(outputPath);
  });
}

export async function concatWavFiles(inputPaths: string[], outputPath: string): Promise<string> {
  if (inputPaths.length === 0) throw new Error("No hay audios para unir");
  await ensureDir(path.dirname(outputPath));

  // Concatenacion segura tras normalizacion (mismo codec/sample rate/channels)
  return new Promise((resolve, reject) => {
    const cmd = ffmpeg();
    for (const input of inputPaths) cmd.input(input);

    const n = inputPaths.length;
    const filter = `${inputPaths.map((_, i) => `[${i}:a]`).join("")}concat=n=${n}:v=0:a=1[a]`;

    cmd
      .complexFilter([filter])
      .outputOptions(["-map [a]"])
      .audioChannels(1)
      .audioFrequency(44100)
      .audioCodec("pcm_s16le")
      .format("wav")
      .on("error", (err) => reject(new Error(`Error concatenando audios: ${err.message}`)))
      .on("end", () => resolve(outputPath))
      .save(outputPath);
  });
}

export interface ModifyAudioOptions {
  startSec?: number;
  endSec?: number;
  volumeDb?: number; // e.g. -3, 4
  normalizeLoudness?: boolean;
  speed?: number; // 0.5 - 2.0 (se compone con atempo)
  silenceStartSec?: number;
  silenceEndSec?: number;
  outputFormat?: AudioFormat;
}

function buildAtempoFilters(speed: number): string[] {
  // ffmpeg atempo supports 0.5..2.0 per filter; compose for out-of-range values.
  const filters: string[] = [];
  let remaining = speed;

  // Clamp to a sensible range to avoid absurd CPU/time.
  if (remaining < 0.25) remaining = 0.25;
  if (remaining > 4) remaining = 4;

  while (remaining < 0.5) {
    filters.push("atempo=0.5");
    remaining = remaining / 0.5;
  }
  while (remaining > 2.0) {
    filters.push("atempo=2.0");
    remaining = remaining / 2.0;
  }
  filters.push(`atempo=${Number(remaining.toFixed(4))}`);
  return filters;
}

export async function modifyAudio(
  inputPath: string,
  outputPath: string,
  options: ModifyAudioOptions,
): Promise<string> {
  await ensureDir(path.dirname(outputPath));

  const filters: string[] = [];

  if (typeof options.volumeDb === "number" && Number.isFinite(options.volumeDb)) {
    filters.push(`volume=${options.volumeDb}dB`);
  }
  if (options.normalizeLoudness) {
    // EBU R128 loudness normalization (good default for WhatsApp voice notes)
    filters.push("loudnorm=I=-16:TP=-1.5:LRA=11");
  }
  if (typeof options.speed === "number" && Number.isFinite(options.speed) && options.speed !== 1) {
    filters.push(...buildAtempoFilters(options.speed));
  }
  if (typeof options.silenceStartSec === "number" && options.silenceStartSec > 0) {
    const ms = Math.round(options.silenceStartSec * 1000);
    filters.push(`adelay=${ms}|${ms}`);
  }
  if (typeof options.silenceEndSec === "number" && options.silenceEndSec > 0) {
    // apad pads with silence indefinitely; we'll stop with -t when duration is known by caller if needed.
    // Simpler: add a silent anullsrc mixed? Not trivial; use apad and set output duration via -shortest is not applicable.
    // Practical approach: apad with whole_dur requires knowing final length; instead we append silence by concat in service when needed.
    // Here we no-op and let service handle end padding using a generated silence segment.
  }

  const outputFormat: AudioFormat = options.outputFormat ?? "mp3";

  return new Promise((resolve, reject) => {
    const cmd = ffmpeg(inputPath).noVideo();

    if (typeof options.startSec === "number" && options.startSec >= 0) {
      cmd.setStartTime(options.startSec);
    }
    if (typeof options.endSec === "number" && options.endSec >= 0) {
      // fluent-ffmpeg uses -to as output option; if start is also present, this gives an absolute end time.
      cmd.outputOptions([`-to ${options.endSec}`]);
    }

    if (filters.length > 0) {
      cmd.audioFilters(filters);
    }

    if (outputFormat === "mp3") {
      cmd.audioCodec("libmp3lame").audioBitrate("128k").format("mp3");
    } else {
      cmd.audioCodec("pcm_s16le").audioFrequency(44100).audioChannels(1).format("wav");
    }

    cmd
      .on("error", (err) => reject(new Error(`Error modificando audio: ${err.message}`)))
      .on("end", () => resolve(outputPath))
      .save(outputPath);
  });
}

export async function generateSilenceWav(durationSec: number, outputPath: string): Promise<string> {
  await ensureDir(path.dirname(outputPath));
  const safeDuration = Math.max(0.1, Math.min(durationSec, 300));
  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(`anullsrc=r=44100:cl=mono`)
      .inputFormat("lavfi")
      .duration(safeDuration)
      .audioCodec("pcm_s16le")
      .audioFrequency(44100)
      .audioChannels(1)
      .format("wav")
      .on("error", (err) => reject(new Error(`Error generando silencio: ${err.message}`)))
      .on("end", () => resolve(outputPath))
      .save(outputPath);
  });
}

export async function convertAudio(inputPath: string, outputPath: string, format: AudioFormat): Promise<string> {
  await ensureDir(path.dirname(outputPath));
  return new Promise((resolve, reject) => {
    const cmd = ffmpeg(inputPath).noVideo();
    if (format === "mp3") {
      cmd.audioCodec("libmp3lame").audioBitrate("128k").format("mp3");
    } else {
      cmd.audioCodec("pcm_s16le").audioFrequency(44100).audioChannels(1).format("wav");
    }
    cmd
      .on("error", (err) => reject(new Error(`Error convirtiendo audio: ${err.message}`)))
      .on("end", () => resolve(outputPath))
      .save(outputPath);
  });
}
