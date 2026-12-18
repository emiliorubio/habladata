import { Router } from "express";
import { surveysRouter } from "./surveys.routes";
import { responsesRouter } from "./responses.routes";
import { audioRouter } from "./audio.routes";

export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "habladata",
    timestamp: new Date().toISOString(),
  });
});

apiRouter.use("/surveys", surveysRouter);
apiRouter.use("/responses", responsesRouter);
apiRouter.use("/audio", audioRouter);
