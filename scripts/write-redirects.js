const fs = require("node:fs");
const path = require("node:path");

const origin = (process.env.API_ORIGIN || "").trim().replace(/\/+$/, "");

if (!origin) {
  console.warn("API_ORIGIN no está definido; no se generó public/_redirects");
  process.exit(0);
}

const target = path.resolve("public/_redirects");
fs.writeFileSync(target, `/api/*  ${origin}/api/:splat  200!\n`, "utf8");
console.log(`Redirect generado: /api/* -> ${origin}/api/:splat`);
