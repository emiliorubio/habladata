import { getSupabaseAdmin } from "../lib/supabase";
import { HttpError } from "../utils/http";
import { ensureQuestionBelongsToSurvey, ensureSurveyExists } from "./surveys.service";
import { ResponseRecord, SurveyMode } from "../types/domain";

export interface CreateResponseInput {
  survey_id: string;
  question_id?: string | null;
  respondent_name?: string;
  respondent_external_id?: string;
  mode: SurveyMode;
  channel?: string;
  location?: string;
  interviewer_name?: string;
  answer_text?: string;
  answer_json?: Record<string, unknown>;
  audio_asset_id?: string | null;
  submitted_at?: string;
  metadata?: Record<string, unknown>;
}

export async function createResponse(input: CreateResponseInput): Promise<ResponseRecord> {
  const supabase = getSupabaseAdmin();
  await ensureSurveyExists(input.survey_id);
  if (input.question_id) {
    await ensureQuestionBelongsToSurvey(input.question_id, input.survey_id);
  }

  if (input.audio_asset_id) {
    const { data: audio, error } = await supabase
      .from("audio_assets")
      .select("id")
      .eq("id", input.audio_asset_id)
      .maybeSingle();
    if (error) throw new Error(`Error validando audio_asset_id: ${error.message}`);
    if (!audio) throw new HttpError(400, "audio_asset_id no existe");
  }

  const payload = {
    survey_id: input.survey_id,
    question_id: input.question_id ?? null,
    respondent_name: input.respondent_name ?? null,
    respondent_external_id: input.respondent_external_id ?? null,
    mode: input.mode,
    channel: input.channel ?? null,
    location: input.location ?? null,
    interviewer_name: input.interviewer_name ?? null,
    answer_text: input.answer_text ?? null,
    answer_json: input.answer_json ?? {},
    audio_asset_id: input.audio_asset_id ?? null,
    submitted_at: input.submitted_at ?? new Date().toISOString(),
    metadata: input.metadata ?? {},
  };

  const { data, error } = await supabase.from("responses").insert(payload).select("*").single();
  if (error) throw new Error(`Error guardando respuesta: ${error.message}`);
  return data as ResponseRecord;
}

export async function listResponsesBySurvey(surveyId: string, limit = 100) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("responses")
    .select("*")
    .eq("survey_id", surveyId)
    .order("submitted_at", { ascending: false })
    .limit(Math.min(limit, 500));
  if (error) throw new Error(`Error listando respuestas: ${error.message}`);
  return (data ?? []) as ResponseRecord[];
}
