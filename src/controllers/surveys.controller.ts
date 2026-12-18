import { Request, Response } from "express";
import { z } from "zod";
import { asyncHandler, getString, HttpError } from "../utils/http";
import { addQuestionsToSurvey, createSurvey, getSurveyDetail, importSurvey, listSurveys } from "../services/surveys.service";
import { SurveyMode } from "../types/domain";
import { generateSurveyDraftFromImage, generateSurveyDraftFromText } from "../services/survey-ai.service";

const surveyModeSchema = z.enum(["virtual", "presencial"]);

const questionSchema = z.object({
  prompt: z.string().min(1),
  type: z.enum(["text", "single_choice", "multiple_choice", "rating", "audio"]).optional(),
  options: z.array(z.any()).optional(),
  order_index: z.number().int().positive().optional(),
  required: z.boolean().optional(),
  metadata: z.record(z.any()).optional(),
});

const createSurveySchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  mode: surveyModeSchema,
  status: z.enum(["draft", "active", "closed"]).optional(),
  location: z.string().optional(),
  interviewer_name: z.string().optional(),
  remote_channel: z.string().optional(),
  starts_at: z.string().datetime().optional(),
  ends_at: z.string().datetime().optional(),
  metadata: z.record(z.any()).optional(),
  questions: z.array(questionSchema).optional(),
});

export const createSurveyHandler = asyncHandler(async (req: Request, res: Response) => {
  const parsed = createSurveySchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "Payload invalido para crear encuesta", parsed.error.flatten());
  }
  const result = await createSurvey(parsed.data);
  res.status(201).json(result);
});

export const listSurveysHandler = asyncHandler(async (req: Request, res: Response) => {
  const mode = getString(req.query.mode) as SurveyMode | undefined;
  const status = getString(req.query.status);
  const limitRaw = getString(req.query.limit);
  const limit = limitRaw ? Number(limitRaw) : undefined;

  if (mode && !["virtual", "presencial"].includes(mode)) {
    throw new HttpError(400, "mode debe ser 'virtual' o 'presencial'");
  }
  const surveys = await listSurveys({ mode, status, limit });
  res.json({ items: surveys, count: surveys.length });
});

export const getSurveyHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await getSurveyDetail(String(req.params.id));
  res.json(data);
});

export const addQuestionsHandler = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({ questions: z.array(questionSchema).min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "Payload invalido para agregar preguntas", parsed.error.flatten());
  }
  const questions = await addQuestionsToSurvey(String(req.params.id), parsed.data.questions);
  res.status(201).json({ items: questions, count: questions.length });
});

export const importSurveyHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body;
  const payload = body?.survey && typeof body.survey === 'object' ? body : body;
  if (!payload || typeof payload !== 'object') throw new HttpError(400, 'Body JSON invalido');
  const result = await importSurvey(payload);
  res.status(201).json({ ...result, imported: true });
});

export const generateSurveyFromImageHandler = asyncHandler(async (req: Request, res: Response) => {
  const file = req.file as Express.Multer.File | undefined;
  if (!file) throw new HttpError(400, "Debes enviar una imagen en el campo 'image'");
  const hint = getString(req.body.hint);
  const mode = getString(req.body.mode) as SurveyMode | undefined;
  if (mode && !['virtual','presencial'].includes(mode)) throw new HttpError(400, 'mode invalido');

  const draft = await generateSurveyDraftFromImage({
    imageBase64: file.buffer.toString("base64"),
    mimeType: file.mimetype || "image/jpeg",
    hint,
    mode,
  });
  res.json({ draft });
});

export const generateSurveyFromTextHandler = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({ prompt: z.string().min(5), mode: z.enum(["virtual","presencial"]).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "Payload invalido para generar encuesta", parsed.error.flatten());
  const draft = await generateSurveyDraftFromText(parsed.data);
  res.json({ draft });
});
