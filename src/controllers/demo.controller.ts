import { createTwoVoiceDemo } from "../services/demo.service";
import { asyncHandler, getString, HttpError } from "../utils/http";
import { Request, Response } from "express";

export const demoTwoVoicesHandler = asyncHandler(async (req: Request, res: Response) => {
  const survey_id = getString(req.body?.survey_id) ?? null;
  const question_id = getString(req.body?.question_id) ?? null;
  const interviewerName = getString(req.body?.interviewerName);
  const topic = getString(req.body?.topic);
  const interviewerVoice = getString(req.body?.interviewerVoice);
  const intervieweeVoice = getString(req.body?.intervieweeVoice);
  const result = await createTwoVoiceDemo({ survey_id, question_id, interviewerName, topic, interviewerVoice, intervieweeVoice });
  res.status(201).json(result);
});
