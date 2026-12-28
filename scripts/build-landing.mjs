// Gera apenas o site institucional. O aplicativo mantém o próprio build Vite.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const site = "https://nekajuridico.com.br/";
const app = "https://app.nekajuridico.com.br";
const out = "dist-site";
let page = readFileSync("public/conheca.html", "utf8")
  .replace(
    /<meta name="robots"[^>]*>/,
    `<link rel="canonical" href="${site}">\n    <meta property="og:url" content="${site}">`,
  )
  .replace(
    /href="(\/(?:cadastro|entrar|termos\.html|privacidade\.html))"/g,
    `href="${app}$1"`,
  );
if (page.includes("noindex") || !page.includes(`href="${app}/cadastro"`))
  throw new Error(
    "Confira o domínio e os links de cadastro antes de publicar.",
  );

mkdirSync(join(out, "marketing"), { recursive: true });
mkdirSync(join(out, "nia"), { recursive: true });
for (const asset of [
  "favicon.svg",
  "favicon.ico",
  "apple-touch-icon.png",
  "neka.svg",
  "neka-claro.svg",
  "neka-social.png",
  "neka-arcadas.svg",
  "marketing/portico.svg",
  "marketing/atrio.svg",
  "nia/01-boas-vindas.webp",
  "nia/02-orientacao.webp",
  "nia/03-anotacao.webp",
  "nia/04-concentracao.webp",
  "nia/05-conclusao.webp",
  "nia/07-lembrete.webp",
  "nia/movimentos.webp",
]) {
  copyFileSync(join("public", asset), join(out, asset));
}
// Quem já visitou o site pode ter a versão anterior de CSS e JS no navegador.
// Mantenha os caminhos originais para o HTML antigo ainda em circulação.
for (const asset of [
  "neka.css",
  "neka.js",
  "nia-motion.css",
  "nia-motion.js",
]) {
  const original = `marketing/${asset}`;
  const bytes = readFileSync(join("public", original));
  writeFileSync(join(out, original), bytes);
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  const versioned = original.replace(".", `.${digest}.`);
  const from = `"/${original}"`;
  if (!page.includes(from)) throw new Error(`Falta a referência a ${original}`);
  writeFileSync(join(out, versioned), bytes);
  page = page.replaceAll(from, `"/${versioned}"`);
}
function save(file, text) {
  writeFileSync(join(out, file), text);
}
save("index.html", page);
save("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${site}sitemap.xml\n`);
save(
  "sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site}</loc></url></urlset>
`,
);
save(
  "404.html",
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Página não encontrada | NEKA</title><link rel="stylesheet" href="/marketing/neka.css"><main class="lead wrap"><h1>Página não encontrada</h1><p>O endereço pode ter mudado.</p><a class="btn" href="/">Conhecer a NEKA</a></main></html>`,
);
save(
  "_headers",
  `/*
  Content-Security-Policy: default-src 'none'; script-src 'self' https://static.cloudflareinsights.com/beacon.min.js https://static.cloudflareinsights.com/beacon.min.js/; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self'; connect-src 'self' https://cloudflareinsights.com/cdn-cgi/rum https://hseympfpcqcygdygiafj.supabase.co/rest/v1/rpc/record_site_event; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  Cross-Origin-Opener-Policy: same-origin
`,
);
