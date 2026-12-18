import express from "express";
import cors from "cors";
import path from "node:path";
import { env } from "./config/env";
import { apiRouter } from "./routes";
import { ensureDir } from "./lib/ffmpeg";
import { errorHandler, notFoundHandler } from "./utils/http";

export function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: true }));

  // Static test UI
  const publicDir = path.resolve(process.cwd(), "public");
  app.use(express.static(publicDir));

  app.use("/api", apiRouter);

  // SPA-ish fallback for root
  app.get("/", (_req, res) => {
    res.sendFile(path.join(publicDir, "index.html"));
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

import os from "node:os";

function getLanUrl(port: number) {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) return `http://${net.address}:${port}`;
    }
  }
  return null;
}

async function main() {
  await ensureDir(env.uploadTempDirAbs);
  const app = createApp();
  const host = "0.0.0.0";
  app.listen(env.PORT, host, () => {
    const lan = getLanUrl(env.PORT);
    console.log(`[server] Listening on http://localhost:${env.PORT}`);
    console.log(`[server] UI: http://localhost:${env.PORT}/`);
    console.log(`[server] Health: http://localhost:${env.PORT}/api/health`);
    if (lan) {
      console.log(`[server] Mobile/LAN: ${lan}/  (abre esto desde tu telefono en la misma red Wi-Fi)`);
    }
  });
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Fatal startup error:", err);
    process.exit(1);
  });
}
