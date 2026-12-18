import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { createTtsAudio } from "../src/services/audio.service";
import { composeAudioSequence } from "../src/services/compose.service";
import { getSupabaseAdmin } from "../src/lib/supabase";
import { ensureDir } from "../src/lib/ffmpeg";
import { env } from "../src/config/env";

const instructions =
  "Habla en español neutro de Latinoamérica, con tono natural y conversacional, ritmo tranquilo y pausas reales, como una persona normal en una encuesta. No suenes robótico ni artificial.";

async function downloadAsset(asset: any, name: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage.from(asset.bucket).download(asset.storage_path);
  if (error || !data) throw new Error(error?.message || "No se pudo descargar el audio");
  const buffer = Buffer.from(await data.arrayBuffer());
  await ensureDir(env.uploadTempDirAbs);
  const localPath = path.resolve(env.uploadTempDirAbs, name);
  await fs.writeFile(localPath, buffer);
  return { localPath, size: buffer.length };
}

async function main() {
  // Simula la parte grabada por el encuestador con una voz natural (marin).
  const user = await createTtsAudio({
    text: "Hola, soy Emilio. Le quiero hacer una encuesta breve sobre la atención de hoy.",
    voice: "marin",
    format: "mp3",
    instructions,
  });

  // Simula la respuesta escrita que el usuario entrega, hablada por otra voz natural (cedar).
  const ai = await createTtsAudio({
    text: "Claro, con mucho gusto. La atención fue rápida y me explicaron todo con claridad.",
    voice: "cedar",
    format: "mp3",
    instructions,
  });

  const downloaded = await downloadAsset(user.asset, `prueba-usuario-${Date.now()}.mp3`);
  try {
    const merged = await composeAudioSequence({
      files: [
        {
          path: downloaded.localPath,
          originalname: "mi-parte.mp3",
          mimetype: "audio/mpeg",
          size: downloaded.size,
        } as Express.Multer.File,
      ],
      manifest: [
        { type: "upload", uploadIndex: 0 },
        { type: "asset", assetId: ai.asset.id },
      ],
      outputFormat: "mp3",
      normalizeLoudness: true,
    });

    console.log(
      JSON.stringify(
        {
          voz_usuario: { id: user.asset.id, voz: "marin", url: user.asset.public_url },
          voz_ia: { id: ai.asset.id, voz: "cedar", url: ai.asset.public_url },
          entrevista_final: {
            id: merged.merged_asset.id,
            url: merged.merged_asset.public_url,
            duracion: merged.merged_asset.duration_seconds,
          },
        },
        null,
        2,
      ),
    );
  } finally {
    await fs.unlink(downloaded.localPath).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
