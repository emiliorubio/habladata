import { getAudioAssetById, createSignedUrlForAsset } from "../lib/storage";
import { asyncHandler, HttpError } from "../utils/http";
import { Request, Response } from "express";

export const downloadAudioAssetHandler = asyncHandler(async (req: Request, res: Response) => {
  const asset = await getAudioAssetById(String(req.params.id));
  if (!asset) throw new HttpError(404, "Audio no encontrado");
  const url = await createSignedUrlForAsset(asset, 60 * 10);
  // Redirect to signed URL; client can use download attribute where supported
  res.redirect(url);
});
