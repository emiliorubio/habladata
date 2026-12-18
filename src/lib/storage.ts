import path from "node:path";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import mime from "mime-types";
import { getSupabaseAdmin } from "./supabase";
import { probeAudio, type AudioProbeInfo } from "./ffmpeg";
import { AudioAssetKind, AudioAssetRecord } from "../types/domain";

export interface UploadLocalFileArgs {
  localPath: string;
  bucket: string;
  storagePath?: string;
  contentType?: string;
  upsert?: boolean;
}

export async function uploadLocalFileToStorage(args: UploadLocalFileArgs) {
  const supabase = getSupabaseAdmin();
  const buffer = await fs.readFile(args.localPath);
  const inferredType =
    args.contentType || (mime.lookup(args.localPath) || "application/octet-stream").toString();
  const storagePath = args.storagePath ?? buildStoragePath(path.basename(args.localPath));

  const { error } = await supabase.storage.from(args.bucket).upload(storagePath, buffer, {
    contentType: inferredType,
    upsert: args.upsert ?? false,
    cacheControl: "3600",
  });

  if (error) {
    throw new Error(`Error subiendo archivo a Supabase Storage (${args.bucket}/${storagePath}): ${error.message}`);
  }

  const { data: signed, error: signedError } = await supabase.storage
    .from(args.bucket)
    .createSignedUrl(storagePath, 60 * 60 * 24 * 7); // 7 days

  if (signedError) {
    // No bloquea el registro; la ruta firmada se puede generar luego.
    console.warn("[storage] No se pudo firmar URL:", signedError.message);
  }

  const stat = await fs.stat(args.localPath).catch(() => null);

  return {
    bucket: args.bucket,
    storagePath,
    publicUrl: signed?.signedUrl ?? null,
    mimeType: inferredType,
    sizeBytes: stat?.size ?? buffer.length,
  };
}

export function buildStoragePath(originalName: string, prefix = "audio") {
  const ext = path.extname(originalName || "").toLowerCase() || ".bin";
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${prefix}/${y}/${m}/${d}/${Date.now()}-${randomUUID()}${ext}`;
}

export interface CreateAudioAssetInput {
  survey_id?: string | null;
  question_id?: string | null;
  response_id?: string | null;
  kind: AudioAssetKind;
  provider?: string | null;
  bucket: string;
  storage_path: string;
  public_url?: string | null;
  mime_type?: string | null;
  duration_seconds?: number | null;
  size_bytes?: number | null;
  source_text?: string | null;
  source_audio_ids?: string[];
  metadata?: Record<string, unknown>;
}

export async function createAudioAsset(input: CreateAudioAssetInput): Promise<AudioAssetRecord> {
  const supabase = getSupabaseAdmin();
  const payload = {
    survey_id: input.survey_id ?? null,
    question_id: input.question_id ?? null,
    response_id: input.response_id ?? null,
    kind: input.kind,
    provider: input.provider ?? null,
    bucket: input.bucket,
    storage_path: input.storage_path,
    public_url: input.public_url ?? null,
    mime_type: input.mime_type ?? null,
    duration_seconds: input.duration_seconds ?? null,
    size_bytes: input.size_bytes ?? null,
    source_text: input.source_text ?? null,
    source_audio_ids: input.source_audio_ids ?? [],
    metadata: input.metadata ?? {},
  };

  const { data, error } = await supabase.from("audio_assets").insert(payload).select("*").single();
  if (error) throw new Error(`Error guardando audio_assets: ${error.message}`);
  return data as AudioAssetRecord;
}

export async function createAudioAssetFromLocalFile(args: {
  localPath: string;
  bucket: string;
  kind: AudioAssetKind;
  provider?: string | null;
  survey_id?: string | null;
  question_id?: string | null;
  response_id?: string | null;
  source_text?: string | null;
  source_audio_ids?: string[];
  metadata?: Record<string, unknown>;
  storagePrefix?: string;
  contentType?: string;
}): Promise<AudioAssetRecord> {
  const filename = path.basename(args.localPath);
  const uploaded = await uploadLocalFileToStorage({
    localPath: args.localPath,
    bucket: args.bucket,
    contentType: args.contentType,
    storagePath: buildStoragePath(filename, args.storagePrefix ?? args.kind),
  });
  const probe: AudioProbeInfo = await probeAudio(args.localPath).catch(() => ({
    durationSeconds: null,
    sizeBytes: uploaded.sizeBytes,
    formatName: undefined,
  }));

  return createAudioAsset({
    survey_id: args.survey_id ?? null,
    question_id: args.question_id ?? null,
    response_id: args.response_id ?? null,
    kind: args.kind,
    provider: args.provider ?? null,
    bucket: uploaded.bucket,
    storage_path: uploaded.storagePath,
    public_url: uploaded.publicUrl,
    mime_type: uploaded.mimeType,
    duration_seconds: probe.durationSeconds,
    size_bytes: probe.sizeBytes ?? uploaded.sizeBytes,
    source_text: args.source_text ?? null,
    source_audio_ids: args.source_audio_ids ?? [],
    metadata: {
      ...(args.metadata ?? {}),
      probe_format: probe.formatName ?? null,
      original_filename: filename,
    },
  });
}

export async function getAudioAssetById(id: string): Promise<AudioAssetRecord | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("audio_assets").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Error consultando audio_asset: ${error.message}`);
  return (data as AudioAssetRecord | null) ?? null;
}

export async function createSignedUrlForAsset(asset: Pick<AudioAssetRecord, "bucket" | "storage_path">, expiresIn = 3600) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage.from(asset.bucket).createSignedUrl(asset.storage_path, expiresIn);
  if (error) throw new Error(`No se pudo generar URL firmada: ${error.message}`);
  return data.signedUrl;
}
