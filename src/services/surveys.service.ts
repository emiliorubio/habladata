import { getSupabaseAdmin } from "../lib/supabase";
import { HttpError } from "../utils/http";
import { QuestionRecord, SurveyMode, SurveyRecord } from "../types/domain";

export interface CreateSurveyInput {
  title: string;
  description?: string;
  mode: SurveyMode;
  status?: "draft" | "active" | "closed";
  location?: string;
  interviewer_name?: string;
  remote_channel?: string;
  starts_at?: string;
  ends_at?: string;
  metadata?: Record<string, unknown>;
  questions?: Array<{
    prompt: string;
    type?: QuestionRecord["type"];
    options?: unknown[];
    order_index?: number;
    required?: boolean;
    metadata?: Record<string, unknown>;
  }>;
}

type AnyObj = Record<string, any>;

function asString(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t || undefined;
}

function normalizeQuestionType(raw: unknown): QuestionRecord["type"] {
  const t = asString(raw)?.toLowerCase();
  switch (t) {
    case "single_choice":
    case "single_choice_spontaneous":
    case "yes_no":
      return "single_choice";
    case "multi_choice":
    case "multiple_choice":
      return "multiple_choice";
    case "rating":
    case "scale":
      return "rating";
    case "audio":
      return "audio";
    case "text":
    case "text_short":
    case "text_long":
    case "open":
    case "price_stock":
    default:
      return "text";
  }
}

function normalizeImportedSurvey(input: AnyObj): CreateSurveyInput {
  const src: AnyObj = (input?.survey && typeof input.survey === "object") ? input.survey : input;
  const questionsRaw = Array.isArray(src?.questions) ? src.questions : Array.isArray(input?.questions) ? input.questions : [];
  if (!src || typeof src !== "object") throw new HttpError(400, "JSON de encuesta invalido");

  const title = asString(src.title) || asString(src.name) || asString(src.survey_title);
  if (!title) throw new HttpError(400, "La encuesta importada debe incluir 'title'");

  const modeRaw = asString(src.mode)?.toLowerCase();
  const inferredPresencial = Boolean(src?.metadata_example?.punto_de_venta || src?.metadata_example?.direccion || src?.location || src?.interviewer_name || src?.metadata_example?.auditor);
  const mode: SurveyMode = modeRaw === "presencial" ? "presencial" : modeRaw === "virtual" ? "virtual" : (inferredPresencial ? "presencial" : "virtual");

  const metadata: Record<string, unknown> = {
    ...(typeof src.metadata === "object" && src.metadata ? src.metadata : {}),
  };
  if (src.metadata_example && typeof src.metadata_example === "object") metadata.metadata_example = src.metadata_example;
  if (src.survey_id) metadata.external_survey_id = src.survey_id;
  if (src.id && !src.survey_id) metadata.external_survey_id = src.id;
  if (src.template_id) metadata.template_id = src.template_id;

  const questions = questionsRaw.map((q: AnyObj, idx: number) => {
    const prompt = asString(q?.prompt) || asString(q?.question) || asString(q?.label) || asString(q?.title);
    if (!prompt) throw new HttpError(400, `La pregunta ${idx + 1} no tiene 'question/prompt'`);
    const options = Array.isArray(q?.options) ? q.options : [];
    const qMeta: Record<string, unknown> = {
      ...(typeof q?.metadata === "object" && q.metadata ? q.metadata : {}),
    };
    for (const k of ["id", "section", "product", "expected_answer_example", "audio_linked", "type_original"]) {
      if (q?.[k] !== undefined) qMeta[k] = q[k];
    }
    if (q?.type !== undefined) qMeta.type_original = q.type;
    return {
      prompt,
      type: normalizeQuestionType(q?.type),
      options,
      order_index: Number.isFinite(Number(q?.order_index)) ? Number(q.order_index) : idx + 1,
      required: Boolean(q?.required),
      metadata: qMeta,
    };
  });

  return {
    title,
    description: asString(src.description) || (asString(src.study_name) ?? undefined),
    mode,
    status: (asString(src.status) as any) || "draft",
    location: asString(src.location) || asString(src?.metadata_example?.direccion) || asString(src?.metadata_example?.punto_de_venta),
    interviewer_name: asString(src.interviewer_name) || asString(src?.metadata_example?.auditor),
    remote_channel: asString(src.remote_channel),
    starts_at: asString(src.starts_at),
    ends_at: asString(src.ends_at),
    metadata,
    questions,
  };
}

export async function importSurvey(input: AnyObj) {
  const normalized = normalizeImportedSurvey(input);
  return createSurvey(normalized);
}

export async function createSurvey(input: CreateSurveyInput) {
  const supabase = getSupabaseAdmin();
  const payload = {
    title: input.title,
    description: input.description ?? null,
    mode: input.mode,
    status: input.status ?? "draft",
    location: input.location ?? null,
    interviewer_name: input.interviewer_name ?? null,
    remote_channel: input.remote_channel ?? null,
    starts_at: input.starts_at ?? null,
    ends_at: input.ends_at ?? null,
    metadata: input.metadata ?? {},
  };

  const { data: survey, error } = await supabase.from("surveys").insert(payload).select("*").single();
  if (error) throw new Error(`Error creando encuesta: ${error.message}`);

  let questions: QuestionRecord[] = [];
  if (input.questions && input.questions.length > 0) {
    const rows = input.questions.map((q, idx) => ({
      survey_id: (survey as SurveyRecord).id,
      prompt: q.prompt,
      type: q.type ?? "text",
      options: q.options ?? [],
      order_index: q.order_index ?? idx + 1,
      required: q.required ?? false,
      metadata: q.metadata ?? {},
    }));
    const { data: inserted, error: qErr } = await supabase.from("questions").insert(rows).select("*");
    if (qErr) throw new Error(`Encuesta creada, pero fallo al crear preguntas: ${qErr.message}`);
    questions = (inserted ?? []) as QuestionRecord[];
  }

  return { survey: survey as SurveyRecord, questions };
}

export async function listSurveys(params?: { mode?: SurveyMode; status?: string; limit?: number }) {
  const supabase = getSupabaseAdmin();
  let query = supabase.from("surveys").select("*").order("created_at", { ascending: false });
  if (params?.mode) query = query.eq("mode", params.mode);
  if (params?.status) query = query.eq("status", params.status);
  query = query.limit(Math.min(params?.limit ?? 50, 200));

  const { data, error } = await query;
  if (error) throw new Error(`Error listando encuestas (verifica SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY y permisos SQL): ${error.message}`);
  return (data ?? []) as SurveyRecord[];
}

export async function getSurveyDetail(surveyId: string) {
  const supabase = getSupabaseAdmin();
  const { data: survey, error } = await supabase.from("surveys").select("*").eq("id", surveyId).maybeSingle();
  if (error) throw new Error(`Error obteniendo encuesta: ${error.message}`);
  if (!survey) throw new HttpError(404, "Encuesta no encontrada");

  const [questionsRes, responsesRes, assetsRes] = await Promise.all([
    supabase.from("questions").select("*").eq("survey_id", surveyId).order("order_index", { ascending: true }),
    supabase
      .from("responses")
      .select("*")
      .eq("survey_id", surveyId)
      .order("submitted_at", { ascending: false })
      .limit(200),
    supabase
      .from("audio_assets")
      .select("*")
      .eq("survey_id", surveyId)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  if (questionsRes.error) throw new Error(`Error obteniendo preguntas: ${questionsRes.error.message}`);
  if (responsesRes.error) throw new Error(`Error obteniendo respuestas: ${responsesRes.error.message}`);
  if (assetsRes.error) throw new Error(`Error obteniendo audios: ${assetsRes.error.message}`);

  return {
    survey: survey as SurveyRecord,
    questions: (questionsRes.data ?? []) as QuestionRecord[],
    responses: responsesRes.data ?? [],
    audio_assets: assetsRes.data ?? [],
  };
}

export async function addQuestionsToSurvey(surveyId: string, questions: CreateSurveyInput["questions"]) {
  if (!questions || questions.length === 0) throw new HttpError(400, "Debes enviar al menos una pregunta");
  const supabase = getSupabaseAdmin();
  await ensureSurveyExists(surveyId);

  const rows = questions.map((q, idx) => ({
    survey_id: surveyId,
    prompt: q.prompt,
    type: q.type ?? "text",
    options: q.options ?? [],
    order_index: q.order_index ?? idx + 1,
    required: q.required ?? false,
    metadata: q.metadata ?? {},
  }));

  const { data, error } = await supabase.from("questions").insert(rows).select("*");
  if (error) throw new Error(`Error creando preguntas: ${error.message}`);
  return (data ?? []) as QuestionRecord[];
}

export async function ensureSurveyExists(surveyId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("surveys").select("id").eq("id", surveyId).maybeSingle();
  if (error) throw new Error(`Error validando encuesta: ${error.message}`);
  if (!data) throw new HttpError(404, "Encuesta no encontrada");
}

export async function ensureQuestionBelongsToSurvey(questionId: string, surveyId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("questions")
    .select("id, survey_id")
    .eq("id", questionId)
    .maybeSingle();
  if (error) throw new Error(`Error validando pregunta: ${error.message}`);
  if (!data) throw new HttpError(404, "Pregunta no encontrada");
  if (data.survey_id !== surveyId) throw new HttpError(400, "La pregunta no pertenece a la encuesta indicada");
}

