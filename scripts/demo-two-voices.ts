import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { createTwoVoiceDemo } from "../src/services/demo.service";
import { getSupabaseAdmin } from "../src/lib/supabase";

async function main() {
  const result = await createTwoVoiceDemo({
    interviewerName: "Ana",
    topic: "la atención recibida hoy",
    interviewerVoice: "marin",
    intervieweeVoice: "cedar",
  });

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage
    .from(result.merged.bucket)
    .download(result.merged.storage_path);
  if (error || !data) throw new Error(error?.message || "No se pudo descargar el demo");

  const localPath = path.resolve("public/demo-encuesta-dos-voces.mp3");
  await fs.writeFile(localPath, Buffer.from(await data.arrayBuffer()));

  console.log(
    JSON.stringify(
      {
        archivo_local: "/demo-encuesta-dos-voces.mp3",
        duracion: result.merged.duration_seconds,
        url: result.merged.public_url,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
