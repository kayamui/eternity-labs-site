// Generates one static HTML page per language from src/template.html and src/i18n/*.json.
//   en  -> /index.html          (x-default)
//   xx  -> /xx/index.html
// Missing keys fall back to English and are reported, so a partial translation never breaks the build.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://eternity-labs.net";

// Endonyms; order is what the language menu shows.
export const LANGUAGES = [
  ["en", "English"], ["tr", "Türkçe"], ["de", "Deutsch"], ["fr", "Français"], ["es", "Español"],
  ["it", "Italiano"], ["pt", "Português"], ["nl", "Nederlands"], ["ca", "Català"], ["pl", "Polski"],
  ["cs", "Čeština"], ["sk", "Slovenčina"], ["sl", "Slovenščina"], ["hr", "Hrvatski"], ["bs", "Bosanski"],
  ["sr", "Српски"], ["hu", "Magyar"], ["ro", "Română"], ["el", "Ελληνικά"], ["bg", "Български"],
  ["mk", "Македонски"], ["sq", "Shqip"], ["mt", "Malti"], ["sv", "Svenska"], ["da", "Dansk"],
  ["nb", "Norsk bokmål"], ["is", "Íslenska"], ["fi", "Suomi"], ["et", "Eesti"], ["lv", "Latviešu"],
  ["lt", "Lietuvių"], ["ga", "Gaeilge"], ["uk", "Українська"], ["ru", "Русский"], ["zh", "简体中文"],
];
const HTML_KEYS = new Set(["city.body"]);           // values allowed to contain markup

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const urlFor = (code) => (code === "en" ? "/" : `/${code}/`);

const template = readFileSync(join(root, "src/template.html"), "utf8");
const logo = readFileSync(join(root, "src/logo.svg"), "utf8").trim();
const en = JSON.parse(readFileSync(join(root, "src/i18n/en.json"), "utf8"));

const available = LANGUAGES.filter(([c]) => existsSync(join(root, `src/i18n/${c}.json`)));
const hreflangs = [
  ...available.map(([c]) => `  <link rel="alternate" hreflang="${c === "zh" ? "zh-Hans" : c}" href="${SITE}${urlFor(c)}" />`),
  `  <link rel="alternate" hreflang="x-default" href="${SITE}/" />`,
].join("\n");

const outputs = [];
for (const [code, name] of available) {
  const dict = JSON.parse(readFileSync(join(root, `src/i18n/${code}.json`), "utf8"));
  const missing = [];
  const lookup = (key) => {
    const [section, k] = key.split(".");
    let v = dict[section]?.[k];
    if (typeof v !== "string") { v = en[section]?.[k]; missing.push(key); }
    if (typeof v !== "string") throw new Error(`Unknown key ${key}`);
    return HTML_KEYS.has(key) ? v : esc(v);
  };

  const langMenu = available.map(([c, n]) =>
    `          <li><a href="${urlFor(c)}" hreflang="${c}" lang="${c}"${c === code ? ' aria-current="page"' : ""}>${n}</a></li>`).join("\n");

  const special = {
    lang: code === "zh" ? "zh-Hans" : code, dir: "ltr", langCode: code.toUpperCase(),
    canonical: SITE + urlFor(code), home: urlFor(code), hreflangs, langMenu, logo,
  };

  const html = template.replace(/\{\{([\w.]+)\}\}/g, (_, key) => (key in special ? special[key] : lookup(key)));
  const file = code === "en" ? join(root, "index.html") : join(root, code, "index.html");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  outputs.push(file);
  if (missing.length) console.warn(`[i18n] ${code}: ${missing.length} key(s) fell back to English: ${[...new Set(missing)].join(", ")}`);
}

writeFileSync(join(root, "public/sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  available.map(([c]) => `  <url><loc>${SITE}${urlFor(c)}</loc></url>`).join("\n") + `\n</urlset>\n`);

console.log(`[i18n] ${outputs.length} page(s): ${available.map(([c]) => c).join(" ")}`);
