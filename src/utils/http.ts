import { Request, Response, NextFunction } from "express";
import multer from "multer";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { env } from "../config/env";
import { ensureDir } from "../lib/ffmpeg";

export class HttpError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function asyncHandler<T extends (req: Request, res: Response, next: NextFunction) => Promise<unknown>>(fn: T) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: "Not found" });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const isMulterSize = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
  const status = isMulterSize ? 413 : err instanceof HttpError ? err.status : 500;
  const message = isMulterSize
    ? `Archivo demasiado grande. Maximo ${env.MAX_UPLOAD_MB}MB`
    : err instanceof Error
      ? err.message
      : "Error interno";

  if (status >= 500) {
    console.error("[error]", err);
  }

  res.status(status).json({
    error: message,
    ...(err instanceof HttpError && err.details ? { details: err.details } : {}),
  });
}

const allowedAudioExt = new Set([".mp3", ".wav", ".ogg", ".opus", ".m4a", ".mp4", ".webm"]);

const storage = multer.diskStorage({
  destination: async (_req, _file, cb) => {
    try {
      await ensureDir(env.uploadTempDirAbs);
      cb(null, env.uploadTempDirAbs);
    } catch (err) {
      cb(err as Error, env.uploadTempDirAbs);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".bin";
    cb(null, `${Date.now()}-${randomUUID()}${ext}`);
  },
});

export const uploadAudio = multer({
  storage,
  limits: {
    fileSize: env.maxUploadBytes,
    files: 20,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = (file.mimetype || "").toLowerCase();
    const mimeOk = mime.startsWith("audio/") || mime === "application/octet-stream" || mime === "video/mp4";
    if (!mimeOk && !allowedAudioExt.has(ext)) {
      cb(new HttpError(400, `Tipo de archivo no permitido: ${file.originalname}`));
      return;
    }
    cb(null, true);
  },
});

const allowedImageExt = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"]);
export const uploadImageMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Math.min(env.maxUploadBytes, 10 * 1024 * 1024), files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = (file.mimetype || "").toLowerCase();
    const ok = mime.startsWith("image/") || allowedImageExt.has(ext);
    if (!ok) return cb(new HttpError(400, `Tipo de imagen no permitido: ${file.originalname || file.mimetype}`));
    cb(null, true);
  },
});

export function getString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

export function getNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export function getBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return undefined;
  const v = value.trim().toLowerCase();
  if (["true", "1", "yes", "si"].includes(v)) return true;
  if (["false", "0", "no"].includes(v)) return false;
  return undefined;
}
