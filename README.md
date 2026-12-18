# HablaData

Aplicación web para crear encuestas y preparar audios de encuestas de forma sencilla:

- **Voces naturales** para simular encuestador y encuestado (por defecto `marin` y `cedar`).
- **Entrevista paso a paso**: grabas tu voz, escribes la respuesta y la app genera la respuesta con otra voz; al final se descarga **un solo audio**.
- **Crear encuestas** escribiéndolas o desde una foto.
- **Unir audios de WhatsApp** y **mejorar audios** (recorte, volumen, velocidad).
- **Instalable desde el celular** como app (PWA).
- Persistencia en **Supabase (PostgreSQL + Storage)**.

## Stack
- Node.js + TypeScript + Express
- Supabase (`@supabase/supabase-js`) para SQL + Storage
- `multer` para uploads
- `ffmpeg` / `fluent-ffmpeg` para procesamiento de audio
- TTS modular via API REST (OpenAI-compatible / ElevenLabs configurable)

## Estructura
```text
.
├─ .vscode/                 # Configuracion VS Code (debug/launch)
├─ public/                  # UI ligera de prueba (HTML + JS vanilla)
├─ src/
│  ├─ config/               # Carga/validacion de entorno
│  ├─ controllers/          # Controladores HTTP
│  ├─ lib/                  # Clientes/helpers (supabase, ffmpeg)
│  ├─ routes/               # Rutas Express
│  ├─ services/             # Logica de negocio (surveys, audio, tts)
│  ├─ types/                # Tipos compartidos
│  ├─ utils/                # Utilidades
│  └─ index.ts              # Entrada del servidor
├─ supabase/schema.sql      # Esquema SQL + RLS base + notas de buckets
├─ .env.example
└─ package.json
```

## Requisitos
- Node.js 20+ (recomendado)
- npm 9+
- `ffmpeg` instalado y disponible en PATH (o configurar `FFMPEG_PATH` / `FFPROBE_PATH`)
- Proyecto en Supabase (PostgreSQL + Storage)

## 1) Instalacion
```bash
npm install
cp .env.example .env
```
En Windows PowerShell:
```powershell
Copy-Item .env.example .env
```

## 2) Configurar Supabase
1. Crea un proyecto en Supabase.
2. Abre el **SQL Editor** y ejecuta el contenido de `supabase/schema.sql`.
3. Crea los buckets de Storage (si no los creaste por SQL/UI):
   - `survey-voices`
   - `whatsapp-raw`
   - `processed-audios`
   Recomendado: buckets **privados** (el backend usa Service Role y puede firmar URLs).
4. Copia las credenciales de **Project Settings > API** al `.env`.

## 3) Variables de entorno (`.env`)
Completa al menos:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `TTS_API_KEY` (si vas a usar generacion de voz IA)

Opcionales útiles:
- `TTS_PROVIDER` (`openai` o `elevenlabs`)
- `TTS_BASE_URL`, `TTS_MODEL`, `TTS_VOICE` (recomendado: `gpt-4o-mini-tts` + `marin`/`cedar`)
- `TTS_INSTRUCTIONS` (frase que controla acento, tono y ritmo para que no suene robótico)
- `SURVEY_AI_API_KEY`, `SURVEY_AI_BASE_URL`, `SURVEY_AI_MODEL` (foto → encuesta; si falta, reutiliza `TTS_API_KEY`)
- `FFMPEG_PATH`, `FFPROBE_PATH` (si ffmpeg no está en PATH)
- `SUPABASE_BUCKET_*` para personalizar nombres de buckets

## 4) Ejecutar
Desarrollo:
```bash
npm run dev
```
Produccion:
```bash
npm run build
npm start
```

La app quedará en `http://localhost:3000` (interfaz en `/`).

### Desde el celular
`npm run dev` escucha en `0.0.0.0` y muestra una URL de red (Mobile/LAN) para abrirla en el teléfono conectado a la misma Wi‑Fi.

- Para **grabar con el micrófono** e instalar la app (PWA), el navegador exige **HTTPS** (o `localhost`). En PC usa `http://localhost:3000`.
- En el teléfono, para probar micrófono/instalación, publica el puerto 3000 con un túnel HTTPS (por ejemplo `cloudflared tunnel --url http://localhost:3000` o `ngrok http 3000`) y abre la URL `https://...` que te den.
- La grabación en la app funciona con Chrome/Android y Safari/iOS cuando la página se abre en un contexto seguro.

## Despliegue (GitHub + Netlify)

El repositorio ya trae `netlify.toml` con la estrategia recomendada:

- **Netlify** publica solo la interfaz (`public/`) y el PWA.
- Las peticiones `/api/*` se redirigen a un **backend Node** mediante la variable `API_ORIGIN`.
- El backend Node (Render/Railway/Fly.io/etc.) es donde deben vivir `SUPABASE_SERVICE_ROLE_KEY`, `TTS_API_KEY` y `ffmpeg`. Nunca subas `.env` a GitHub.

En Netlify:
1. Importa el repositorio de GitHub.
2. Build command: `npm run build` (ya viene en `netlify.toml`).
3. Publish directory: `public` (ya viene en `netlify.toml`).
4. Agrega la variable de entorno `API_ORIGIN` con la URL de tu backend.

> No conviene correr todo el backend directamente en Netlify Functions todavía: `ffmpeg`, las subidas grandes y el procesamiento de audio pueden superar los límites de tiempo/tamaño de las funciones serverless.

## Endpoints principales
### Encuestas
- `POST /api/surveys` Crea encuesta (virtual/presencial) y preguntas
- `GET /api/surveys` Lista encuestas
- `GET /api/surveys/:id` Detalle de encuesta + preguntas + respuestas + audios
- `POST /api/surveys/:id/questions` Agrega preguntas
- `POST /api/surveys/import` Crea encuesta desde plantilla (formato Gemini/app)
- `POST /api/surveys/generate-from-image` Crea borrador desde una foto
- `POST /api/responses` Registra respuesta (con metadatos por modalidad)

### Audio / IA
- `GET /api/audio/tts/voices` Listado de voces disponibles
- `POST /api/audio/tts` Genera voz natural desde texto y guarda en Supabase
- `POST /api/audio/demo-two-voices` Demo con dos voces en un solo audio
- `POST /api/audio/compose-sequence` Une turnos grabados + respuestas IA en un solo audio
- `POST /api/audio/merge` Sube y une múltiples audios de WhatsApp
- `POST /api/audio/modify` Aplica transformaciones con ffmpeg

### Utilidad
- `GET /api/health` Healthcheck
- `GET /api/audio/jobs/:id` Estado/detalle de job de audio
- `GET /api/audio/assets` Lista de audios registrados

## Ejemplo rapido (crear encuesta)
```bash
curl -X POST http://localhost:3000/api/surveys \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Satisfaccion de servicio",
    "mode": "virtual",
    "description": "Campana piloto",
    "questions": [
      {"prompt":"Como calificas la atencion?","type":"rating","order_index":1},
      {"prompt":"Que podemos mejorar?","type":"text","order_index":2}
    ]
  }'
```

## Notas de implementacion
- Los archivos temporales se guardan en `UPLOAD_TEMP_DIR` y se limpian al finalizar cada request de audio.
- La union de audios normaliza a WAV PCM 44.1kHz mono antes de concatenar para evitar fallos por codecs distintos de WhatsApp.
- La UI en `public/index.html` es una consola de pruebas funcional (no un frontend productivo final).

## Siguientes mejoras sugeridas
- Autenticacion real (Supabase Auth / JWT) y politicas RLS por usuario.
- Cola de trabajos (BullMQ / Supabase Edge Functions) para audios largos.
- Webhooks/estado en tiempo real de jobs.
- Tests automatizados (unit/integration) y validaciones mas estrictas de MIME.
