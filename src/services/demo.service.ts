import { createTtsAudio, mergeWhatsappAudios } from "./audio.service";
import { getSupabaseAdmin } from "../lib/supabase";
import fs from "node:fs/promises";
import path from "node:path";
import { ensureDir } from "../lib/ffmpeg";
import { env } from "../config/env";

export async function createTwoVoiceDemo(args?: {
  survey_id?: string | null;
  question_id?: string | null;
  interviewerName?: string;
  topic?: string;
  interviewerVoice?: string;
  intervieweeVoice?: string;
  instructions?: string;
}) {
  const interviewerName = args?.interviewerName?.trim() || "Ana";
  const topic = args?.topic?.trim() || "la atención recibida hoy";
  const interviewerVoice = args?.interviewerVoice?.trim() || "marin";
  const intervieweeVoice = args?.intervieweeVoice?.trim() || "cedar";

  const tts1 = await createTtsAudio({
    text: `Hola, buen día. Soy ${interviewerName} y voy a hacerle una encuesta breve. ¿Cómo calificaría ${topic}, del uno al cinco?`,
    survey_id: args?.survey_id ?? null,
    question_id: args?.question_id ?? null,
    voice: interviewerVoice,
    format: "mp3",
    instructions: args?.instructions,
  });

  const tts2 = await createTtsAudio({
    text: "Le doy un cinco. La atención fue muy rápida y me explicaron todo con claridad.",
    survey_id: args?.survey_id ?? null,
    question_id: args?.question_id ?? null,
    voice: intervieweeVoice,
    format: "mp3",
    instructions: args?.instructions,
  });

  const supabase = getSupabaseAdmin();
  async function downloadAsset(asset: any, name: string) {
    const { data, error } = await supabase.storage.from(asset.bucket).download(asset.storage_path);
    if (error || !data) throw new Error(error?.message || "No se pudo descargar audio temporal");
    const buf = Buffer.from(await data.arrayBuffer());
    await ensureDir(env.uploadTempDirAbs);
    const filePath = path.resolve(env.uploadTempDirAbs, name);
    await fs.writeFile(filePath, buf);
    return { path: filePath, originalname: name, mimetype: "audio/mpeg", size: buf.length } as any;
  }

  const f1 = await downloadAsset(tts1.asset, `demo-encuestador-${Date.now()}.mp3`);
  const f2 = await downloadAsset(tts2.asset, `demo-encuestado-${Date.now()}.mp3`);
  try {
    const merged = await mergeWhatsappAudios({
      files: [f1, f2],
      survey_id: args?.survey_id ?? null,
      question_id: args?.question_id ?? null,
      outputFormat: "mp3",
      normalizeLoudness: true,
    });
    return {
      interviewer: tts1.asset,
      interviewee: tts2.asset,
      merged: merged.merged_asset,
      job: merged.job,
    };
  } finally {
    await Promise.allSettled([fs.unlink(f1.path), fs.unlink(f2.path)]);
  }
}
