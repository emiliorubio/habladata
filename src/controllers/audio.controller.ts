import { Request, Response } from "express";
import { z } from "zod";
import { asyncHandler, getBoolean, getNumber, getString, HttpError } from "../utils/http";
import { createTtsAudio, mergeWhatsappAudios, modifyExistingAudio } from "../services/audio.service";
import { getAudioJobById, listAudioJobs } from "../services/audio-jobs.service";
import { getSupabaseAdmin } from "../lib/supabase";
import { TTS_VOICE_OPTIONS } from "../services/tts.service";

const ttsSchema = z.object({
  text: z.string().min(1).max(5000),
  survey_id: z.string().uuid().optional().nullable(),
  question_id: z.string().uuid().optional().nullable(),
  response_id: z.string().uuid().optional().nullable(),
  voice: z.string().optional(),
  model: z.string().optional(),
  format: z.enum(["mp3", "wav"]).optional(),
  speed: z.number().min(0.25).max(4).optional(),
  instructions: z.string().max(1000).optional(),
});

export const ttsHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = {
    ...req.body,
    speed: req.body?.speed !== undefined ? Number(req.body.speed) : undefined,
  };
  const parsed = ttsSchema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(400, "Payload invalido para TTS", parsed.error.flatten());
  }
  const result = await createTtsAudio(parsed.data);
  res.status(201).json(result);
});

export const ttsVoicesHandler = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ items: TTS_VOICE_OPTIONS });
});

export const mergeHandler = asyncHandler(async (req: Request, res: Response) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const outputFormat = (getString(req.body.outputFormat) as "mp3" | "wav" | undefined) ?? "mp3";
  if (!["mp3", "wav"].includes(outputFormat)) throw new HttpError(400, "outputFormat invalido");

  const result = await mergeWhatsappAudios({
    files,
    survey_id: getString(req.body.survey_id) ?? null,
    question_id: getString(req.body.question_id) ?? null,
    response_id: getString(req.body.response_id) ?? null,
    outputFormat,
    normalizeLoudness: getBoolean(req.body.normalizeLoudness) ?? true,
  });
  res.status(201).json(result);
});

export const modifyHandler = asyncHandler(async (req: Request, res: Response) => {
  const file = (req.file as Express.Multer.File | undefined) ?? undefined;
  const outputFormat = (getString(req.body.outputFormat) as "mp3" | "wav" | undefined) ?? "mp3";
  if (!["mp3", "wav"].includes(outputFormat)) throw new HttpError(400, "outputFormat invalido");

  const result = await modifyExistingAudio({
    file,
    source_asset_id: getString(req.body.source_asset_id),
    survey_id: getString(req.body.survey_id) ?? null,
    question_id: getString(req.body.question_id) ?? null,
    response_id: getString(req.body.response_id) ?? null,
    startSec: getNumber(req.body.startSec),
    endSec: getNumber(req.body.endSec),
    volumeDb: getNumber(req.body.volumeDb),
    normalizeLoudness: getBoolean(req.body.normalizeLoudness) ?? false,
    speed: getNumber(req.body.speed),
    silenceStartSec: getNumber(req.body.silenceStartSec),
    silenceEndSec: getNumber(req.body.silenceEndSec),
    outputFormat,
  });
  res.status(201).json(result);
});

export const getAudioJobHandler = asyncHandler(async (req: Request, res: Response) => {
  const job = await getAudioJobById(String(req.params.id));
  res.json(job);
});

export const listAudioJobsHandler = asyncHandler(async (_req: Request, res: Response) => {
  const items = await listAudioJobs(100);
  res.json({ items, count: items.length });
});

export const listAudioAssetsHandler = asyncHandler(async (req: Request, res: Response) => {
  const supabase = getSupabaseAdmin();
  const surveyId = getString(req.query.survey_id);
  let query = supabase.from("audio_assets").select("*").order("created_at", { ascending: false }).limit(100);
  if (surveyId) query = query.eq("survey_id", surveyId);
  const { data, error } = await query;
  if (error) throw new HttpError(500, `Error listando audio_assets: ${error.message}`);
  res.json({ items: data ?? [], count: (data ?? []).length });
});
