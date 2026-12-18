import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { assertTtsConfigured, env } from "../config/env";
import { ensureDir, tempPath } from "../lib/ffmpeg";

export interface GenerateSpeechInput {
  text: string;
  voice?: string;
  model?: string;
  format?: "mp3" | "wav";
  speed?: number; // provider-dependent; used for OpenAI-compatible
  instructions?: string;
}

export interface GeneratedSpeechResult {
  localPath: string;
  provider: string;
  mimeType: string;
  format: "mp3" | "wav";
  voice: string;
  model: string;
}

export const TTS_VOICE_OPTIONS = [
  { id: "marin", label: "Marin (recomendada, muy natural)" },
  { id: "cedar", label: "Cedar (recomendada, muy natural)" },
  { id: "coral", label: "Coral (cálida)" },
  { id: "ash", label: "Ash (suave)" },
  { id: "sage", label: "Sage (serena)" },
  { id: "alloy", label: "Alloy (neutra)" },
  { id: "nova", label: "Nova (clara)" },
  { id: "onyx", label: "Onyx (profunda)" },
  { id: "shimmer", label: "Shimmer (brillante)" },
  { id: "fable", label: "Fable (expresiva)" },
  { id: "echo", label: "Echo (variable)" },
  { id: "ballad", label: "Ballad (melódica)" },
  { id: "verse", label: "Verse (versátil)" },
] as const;

export async function generateSpeechToFile(input: GenerateSpeechInput): Promise<GeneratedSpeechResult> {
  assertTtsConfigured();
  const provider = env.TTS_PROVIDER;
  if (provider === "elevenlabs") {
    return generateWithElevenLabs(input);
  }
  return generateWithOpenAICompatible(input);
}

async function generateWithOpenAICompatible(input: GenerateSpeechInput): Promise<GeneratedSpeechResult> {
  const voice = input.voice || env.TTS_VOICE;
  const model = input.model || env.TTS_MODEL;
  const format = input.format || env.TTS_FORMAT;
  const instructions = (input.instructions ?? env.TTS_INSTRUCTIONS ?? "").trim() ||
    "Habla en espanol latino neutro, con tono natural y conversacional, como una persona real en una encuesta. No suenes robotico.";

  // OpenAI-compatible endpoint: POST /audio/speech
  const url = `${env.TTS_BASE_URL.replace(/\/$/, "")}/audio/speech`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.TTS_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      voice,
      input: input.text,
      format,
      instructions,
      ...(typeof input.speed === "number" ? { speed: input.speed } : {}),
    }),
  });

  if (!res.ok) {
    const errText = await safeReadText(res);
    throw new Error(`TTS provider error (${res.status}): ${errText.slice(0, 500)}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  await ensureDir(env.uploadTempDirAbs);
  const localPath = tempPath(format, "tts");
  await fs.writeFile(localPath, buffer);

  return {
    localPath,
    provider: "openai-compatible",
    mimeType: format === "wav" ? "audio/wav" : "audio/mpeg",
    format,
    voice,
    model,
  };
}

async function generateWithElevenLabs(input: GenerateSpeechInput): Promise<GeneratedSpeechResult> {
  // ElevenLabs: POST /v1/text-to-speech/{voice_id}
  const voice = input.voice || env.TTS_VOICE; // voice_id
  const model = input.model || env.TTS_MODEL || "eleven_multilingual_v2";
  const format = input.format || "mp3";

  const base = env.TTS_BASE_URL.replace(/\/$/, ""); // e.g. https://api.elevenlabs.io/v1
  const url = `${base}/text-to-speech/${encodeURIComponent(voice)}${format === "mp3" ? "?output_format=mp3_44100_128" : ""}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "xi-api-key": env.TTS_API_KEY!,
      "Content-Type": "application/json",
      Accept: format === "wav" ? "audio/wav" : "audio/mpeg",
    },
    body: JSON.stringify({
      text: input.text,
      model_id: model,
    }),
  });

  if (!res.ok) {
    const errText = await safeReadText(res);
    throw new Error(`ElevenLabs TTS error (${res.status}): ${errText.slice(0, 500)}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  await ensureDir(env.uploadTempDirAbs);
  const ext = format === "wav" ? "wav" : "mp3";
  const localPath = path.join(env.uploadTempDirAbs, `tts-eleven-${Date.now()}-${randomUUID()}.${ext}`);
  await fs.writeFile(localPath, buffer);

  return {
    localPath,
    provider: "elevenlabs",
    mimeType: format === "wav" ? "audio/wav" : "audio/mpeg",
    format,
    voice,
    model,
  };
}

async function safeReadText(res: Response) {
  try {
    return await res.text();
  } catch {
    return "<no body>";
  }
}
