import { Request, Response } from "express";
import { asyncHandler, getBoolean, getString, HttpError } from "../utils/http";
import { composeAudioSequence } from "../services/compose.service";

export const composeSequenceHandler = asyncHandler(async (req: Request, res: Response) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const manifestRaw = getString(req.body.manifest);
  if (!manifestRaw) throw new HttpError(400, "Falta manifest");
  let manifest: any[];
  try {
    manifest = JSON.parse(manifestRaw);
  } catch {
    throw new HttpError(400, "manifest invalido");
  }
  if (!Array.isArray(manifest) || manifest.length === 0) throw new HttpError(400, "manifest vacio");

  const result = await composeAudioSequence({
    files,
    manifest,
    survey_id: getString(req.body.survey_id) ?? null,
    question_id: getString(req.body.question_id) ?? null,
    outputFormat: (getString(req.body.outputFormat) as "mp3" | "wav") ?? "mp3",
    normalizeLoudness: getBoolean(req.body.normalizeLoudness) ?? true,
  });
  res.status(201).json(result);
});
