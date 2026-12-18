import { getSupabaseAdmin } from "../lib/supabase";
import { HttpError } from "../utils/http";
import { AudioJobRecord, AudioJobStatus, AudioJobType } from "../types/domain";

export async function createAudioJob(input: {
  survey_id?: string | null;
  question_id?: string | null;
  response_id?: string | null;
  type: AudioJobType;
  status?: AudioJobStatus;
  input_asset_ids?: string[];
  params?: Record<string, unknown>;
}): Promise<AudioJobRecord> {
  const supabase = getSupabaseAdmin();
  const payload = {
    survey_id: input.survey_id ?? null,
    question_id: input.question_id ?? null,
    response_id: input.response_id ?? null,
    type: input.type,
    status: input.status ?? "queued",
    input_asset_ids: input.input_asset_ids ?? [],
    params: input.params ?? {},
    result: {},
  };
  const { data, error } = await supabase.from("audio_jobs").insert(payload).select("*").single();
  if (error) throw new Error(`Error creando audio_job: ${error.message}`);
  return data as AudioJobRecord;
}

export async function updateAudioJob(
  id: string,
  patch: Partial<Pick<AudioJobRecord, "status" | "output_asset_id" | "result" | "error_message" | "started_at" | "completed_at">> & {
    params?: Record<string, unknown>;
    input_asset_ids?: string[];
  },
): Promise<AudioJobRecord> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("audio_jobs").update(patch).eq("id", id).select("*").single();
  if (error) throw new Error(`Error actualizando audio_job ${id}: ${error.message}`);
  return data as AudioJobRecord;
}

export async function getAudioJobById(id: string): Promise<AudioJobRecord> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("audio_jobs").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Error consultando audio_job: ${error.message}`);
  if (!data) throw new HttpError(404, "Audio job no encontrado");
  return data as AudioJobRecord;
}

export async function listAudioJobs(limit = 50): Promise<AudioJobRecord[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("audio_jobs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Error listando audio_jobs: ${error.message}`);
  return (data ?? []) as AudioJobRecord[];
}
