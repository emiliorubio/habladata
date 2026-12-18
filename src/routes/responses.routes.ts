import { Router } from "express";
import { createResponseHandler, listResponsesHandler } from "../controllers/responses.controller";

export const responsesRouter = Router();

responsesRouter.post("/", createResponseHandler);
responsesRouter.get("/", listResponsesHandler);
