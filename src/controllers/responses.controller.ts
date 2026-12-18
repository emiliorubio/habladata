import { Request, Response } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../utils/http";
import { createResponse, listResponsesBySurvey } from "../services/responses.service";

const createResponseSchema = z.object({
  survey_id: z.string().uuid(),
  question_id: z.string().uuid().optional().nullable(),
  respondent_name: z.string().optional(),
  respondent_external_id: z.string().optional(),
  mode: z.enum(["virtual", "presencial"]),
  channel: z.string().optional(),
  location: z.string().optional(),
  interviewer_name: z.string().optional(),
  answer_text: z.string().optional(),
  answer_json: z.record(z.any()).optional(),
  audio_asset_id: z.string().uuid().optional().nullable(),
  submitted_at: z.string().datetime().optional(),
  metadata: z.record(z.any()).optional(),
});

export const createResponseHandler = asyncHandler(async (req: Request, res: Response) => {
  const parsed = createResponseSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "Payload invalido para registrar respuesta", parsed.error.flatten());
  }
  const response = await createResponse(parsed.data);
  res.status(201).json(response);
});

export const listResponsesHandler = asyncHandler(async (req: Request, res: Response) => {
  const surveyId = String(req.query.survey_id || "");
  if (!surveyId) throw new HttpError(400, "survey_id es requerido");
  const items = await listResponsesBySurvey(surveyId);
  res.json({ items, count: items.length });
});
