import "dotenv/config";
import { z } from "zod";
import path from "node:path";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  BASE_URL: z.string().url().optional(),

  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  SUPABASE_ANON_KEY: z.string().optional(),

  SUPABASE_BUCKET_VOICES: z.string().min(1).default("survey-voices"),
  SUPABASE_BUCKET_WHATSAPP: z.string().min(1).default("whatsapp-raw"),
  SUPABASE_BUCKET_PROCESSED: z.string().min(1).default("processed-audios"),

  TTS_PROVIDER: z.enum(["openai", "elevenlabs"]).default("openai"),
  TTS_API_KEY: z.string().optional(),
  TTS_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  TTS_MODEL: z.string().default("gpt-4o-mini-tts"),
  TTS_VOICE: z.string().default("marin"),
  TTS_FORMAT: z.enum(["mp3", "wav"]).default("mp3"),
  TTS_INSTRUCTIONS: z.string().optional(),

  // Optional: survey generation from image/text using OpenAI-compatible chat endpoint
  SURVEY_AI_API_KEY: z.string().optional(),
  SURVEY_AI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  SURVEY_AI_MODEL: z.string().default("gpt-4.1-mini"),

  FFMPEG_PATH: z.string().optional(),
  FFPROBE_PATH: z.string().optional(),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(50),
  UPLOAD_TEMP_DIR: z.string().default("./uploads/temp"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  throw new Error("Invalid environment configuration");
}

const raw = parsed.data;

export const env = {
  ...raw,
  isProd: raw.NODE_ENV === "production",
  uploadTempDirAbs: path.resolve(process.cwd(), raw.UPLOAD_TEMP_DIR),
  maxUploadBytes: Math.floor(raw.MAX_UPLOAD_MB * 1024 * 1024),
};

export function assertSupabaseConfigured() {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(
      "Supabase no esta configurado. Define SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en tu .env",
    );
  }
}

export function assertTtsConfigured() {
  if (!env.TTS_API_KEY) {
    throw new Error("TTS no esta configurado. Define TTS_API_KEY en tu .env");
  }
}

export function getSurveyAiConfig() {
  const apiKey = env.SURVEY_AI_API_KEY || env.TTS_API_KEY;
  if (!apiKey) {
    throw new Error("IA para encuestas no configurada. Define SURVEY_AI_API_KEY (o reutiliza TTS_API_KEY) en tu .env");
  }
  return {
    apiKey,
    baseUrl: env.SURVEY_AI_BASE_URL || env.TTS_BASE_URL,
    model: env.SURVEY_AI_MODEL || "gpt-4.1-mini",
  };
}
