import { Router } from "express";
import { uploadAudio } from "../utils/http";
import { demoTwoVoicesHandler } from "../controllers/demo.controller";
import { composeSequenceHandler } from "../controllers/compose.controller";
import { downloadAudioAssetHandler } from "../controllers/download.controller";
import {
  getAudioJobHandler,
  listAudioAssetsHandler,
  listAudioJobsHandler,
  mergeHandler,
  modifyHandler,
  ttsHandler,
  ttsVoicesHandler,
} from "../controllers/audio.controller";

export const audioRouter = Router();

audioRouter.get("/tts/voices", ttsVoicesHandler);
audioRouter.post("/tts", ttsHandler);
audioRouter.post("/demo-two-voices", demoTwoVoicesHandler);
audioRouter.post("/compose-sequence", uploadAudio.array("files", 50), composeSequenceHandler);
audioRouter.post("/merge", uploadAudio.array("files", 20), mergeHandler);
audioRouter.post("/modify", uploadAudio.single("file"), modifyHandler);
audioRouter.get("/jobs", listAudioJobsHandler);
audioRouter.get("/jobs/:id", getAudioJobHandler);
audioRouter.get("/assets/:id/download", downloadAudioAssetHandler);
audioRouter.get("/assets", listAudioAssetsHandler);
