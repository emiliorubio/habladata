import { getSurveyAiConfig } from "../config/env";

export type GeneratedSurveyDraft = {
  survey_id?: string;
  title: string;
  description?: string;
  mode?: "virtual" | "presencial";
  metadata_example?: Record<string, unknown>;
  questions: Array<{
    id?: string;
    section?: string;
    type?: string;
    question?: string;
    prompt?: string;
    options?: unknown[];
    expected_answer_example?: unknown;
    audio_linked?: boolean;
    product?: string;
    metadata?: Record<string, unknown>;
    required?: boolean;
  }>;
};

function extractJsonObject(text: string): any {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("La IA no devolvio contenido");
  try {
    return JSON.parse(trimmed);
  } catch {
    // try to extract first JSON object block
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      const slice = trimmed.slice(start, end + 1);
      return JSON.parse(slice);
    }
    throw new Error("No se pudo parsear JSON generado por IA");
  }
}

async function callOpenAIChat(body: Record<string, unknown>) {
  const { apiKey, baseUrl, model } = getSurveyAiConfig();
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, ...body }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Error IA (${res.status}): ${errText.slice(0, 500)}`);
  }
  return res.json() as Promise<any>;
}

const SYSTEM_PROMPT = `Eres un asistente que convierte encuestas (texto o foto) en un JSON estructurado para una app de encuestas.
Responde SOLO con JSON valido (sin markdown).
Formato requerido:
{
  "survey_id": "string-opcional",
  "title": "string",
  "description": "string opcional",
  "mode": "virtual|presencial",
  "metadata_example": { "campo": "valor" },
  "questions": [
    {
      "id": "id_corto",
      "section": "Seccion",
      "type": "text_short|single_choice|multi_choice|price_stock|rating|audio|text",
      "question": "Pregunta...",
      "options": ["..."],
      "product": "opcional",
      "expected_answer_example": "o objeto/array",
      "audio_linked": false,
      "required": false
    }
  ]
}
Reglas:
- Conserva la intencion original de la encuesta.
- Si la foto/texto sugiere visita en terreno, usa mode "presencial".
- Si es formulario online, usa mode "virtual".
- No inventes preguntas; si algo es ilegible marca "ilegible" en question.
- Incluye options cuando sea opcion multiple/seleccion unica.
- Para tablas de precio/disponibilidad usa type "price_stock" y product.`;

export async function generateSurveyDraftFromImage(args: {
  imageBase64: string;
  mimeType?: string;
  hint?: string;
  mode?: "virtual" | "presencial";
}): Promise<GeneratedSurveyDraft> {
  const dataUrl = `data:${args.mimeType || "image/jpeg"};base64,${args.imageBase64}`;
  const userText = [
    "Extrae esta encuesta desde la imagen y devuelvela en el JSON requerido.",
    args.hint ? `Contexto adicional: ${args.hint}` : "",
    args.mode ? `Forzar modo: ${args.mode}` : "",
  ].filter(Boolean).join("\n");

  const json = await callOpenAIChat({
    temperature: 0.2,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: userText },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ],
  });

  const content = json?.choices?.[0]?.message?.content;
  const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((c: any) => c?.text || "").join("\n") : "";
  return extractJsonObject(text) as GeneratedSurveyDraft;
}

export async function generateSurveyDraftFromText(args: {
  prompt: string;
  mode?: "virtual" | "presencial";
}): Promise<GeneratedSurveyDraft> {
  const json = await callOpenAIChat({
    temperature: 0.4,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: `${args.prompt}\n${args.mode ? `Forzar modo: ${args.mode}` : ""}`.trim(),
      },
    ],
  });
  const content = json?.choices?.[0]?.message?.content;
  const text = typeof content === "string" ? content : "";
  return extractJsonObject(text) as GeneratedSurveyDraft;
}
