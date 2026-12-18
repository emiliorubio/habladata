export type SurveyMode = "virtual" | "presencial";
export type QuestionType = "text" | "single_choice" | "multiple_choice" | "rating" | "audio";
export type AudioAssetKind = "tts" | "whatsapp_raw" | "merged" | "modified" | "response_upload";
export type AudioJobType = "tts" | "merge_whatsapp" | "modify_audio";
export type AudioJobStatus = "queued" | "processing" | "completed" | "failed";

export interface SurveyRecord {
  id: string;
  title: string;
  description: string | null;
  mode: SurveyMode;
  status: "draft" | "active" | "closed";
  location: string | null;
  interviewer_name: string | null;
  remote_channel: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface QuestionRecord {
  id: string;
  survey_id: string;
  prompt: string;
  type: QuestionType;
  options: unknown[];
  order_index: number;
  required: boolean;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ResponseRecord {
  id: string;
  survey_id: string;
  question_id: string | null;
  respondent_name: string | null;
  respondent_external_id: string | null;
  mode: SurveyMode;
  channel: string | null;
  location: string | null;
  interviewer_name: string | null;
  answer_text: string | null;
  answer_json: Record<string, unknown>;
  audio_asset_id: string | null;
  submitted_at: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AudioAssetRecord {
  id: string;
  survey_id: string | null;
  question_id: string | null;
  response_id: string | null;
  kind: AudioAssetKind;
  provider: string | null;
  bucket: string;
  storage_path: string;
  public_url: string | null;
  mime_type: string | null;
  duration_seconds: number | null;
  size_bytes: number | null;
  source_text: string | null;
  source_audio_ids: string[];
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AudioJobRecord {
  id: string;
  survey_id: string | null;
  question_id: string | null;
  response_id: string | null;
  type: AudioJobType;
  status: AudioJobStatus;
  input_asset_ids: string[];
  output_asset_id: string | null;
  params: Record<string, unknown>;
  result: Record<string, unknown>;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}
