import { Router } from "express";
import { uploadImageMemory } from "../utils/http";
import {
  addQuestionsHandler,
  createSurveyHandler,
  generateSurveyFromImageHandler,
  generateSurveyFromTextHandler,
  getSurveyHandler,
  importSurveyHandler,
  listSurveysHandler,
} from "../controllers/surveys.controller";

export const surveysRouter = Router();

surveysRouter.post("/", createSurveyHandler);
surveysRouter.post("/import", importSurveyHandler);
surveysRouter.post("/generate-from-image", uploadImageMemory.single("image"), generateSurveyFromImageHandler);
surveysRouter.post("/generate-from-text", generateSurveyFromTextHandler);
surveysRouter.get("/", listSurveysHandler);
surveysRouter.get("/:id", getSurveyHandler);
surveysRouter.post("/:id/questions", addQuestionsHandler);
