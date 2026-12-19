import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { wikiVehicleFactionId } from "../../lib/wiki-vehicle-identity.ts";
import {
  communityAliasesPath, factionCatalogPath, factionPresentationPath,
  vehiclePresentationPath, wikiUrl,
} from "../../lib/wiki-source.ts";

const root = path.resolve(import.meta.dirname, "../..");
const client = path.join(root, "dist/client");
const readJson = async file => JSON.parse(await readFile(file, "utf8"));

export function catalogHints(manifest, edition, page, group) {
  const modules = new Set();
  const data = new Set([factionCatalogPath]);
  const bootstrap = `generated/catalog-bootstrap/${edition}`;
  function addModule(key) {
    const entry = manifest[key];
    if (!entry || modules.has(entry.file)) return;
    modules.add(entry.file);
    for (const dep of entry.imports ?? []) addModule(dep);
  }
  for (const key of [
    "app/DailyActiveBeacon.tsx", "app/SiteLanguageProvider.tsx",
    "node_modules/vinext/dist/shims/slot.js", "node_modules/vinext/dist/shims/error-boundary.js",
  ]) addModule(key);
  if (page === "duel" || page === "ranker") {
    addModule(edition === "china" ? "generated/china-catalog-index.json" : "generated/catalog-index.json");
    data.add(vehiclePresentationPath);
  } else {
    addModule(`${bootstrap}/index.json`);
    if (page === "vehicles") addModule(`${bootstrap}/routes.json`);
    if (group) {
      addModule(`${bootstrap}/groups/${group.id}.json`);
      for (const faction of group.factions) data.add(factionPresentationPath(faction));
    }
  }
  if (page !== "home") data.add(communityAliasesPath);
  return { modules: [...modules], data: [...data].map(wikiUrl) };
}

export function insertHints(html, hints) {
  const links = [];
  for (const [kind, urls] of [["module", hints.modules.map(file => "/" + file)], ["data", hints.data]]) {
    for (const url of urls) {
      if (/["<>\s]/u.test(url)) throw Error("Invalid resource hint URL");
      const href = url.replaceAll("&", "&amp;");
      if (html.includes('href="' + href + '"')) continue;
      const rel = kind === "module" ? 'rel="modulepreload"' : 'rel="preload" as="fetch"';
      links.push(`<link ${rel} href="${href}" crossorigin="anonymous"/>`);
    }
  }
  if (!html.includes("</head>")) throw Error("Missing exported page head");
  return html.replace("</head>", () => links.join("") + "</head>");
}

async function addCatalogHints(edition) {
  const manifest = await readJson(path.join(client, ".vite/manifest.json"));
  const prefix = edition === "china" ? "china/" : "";
  const pages = new Map();
  function add(file, page, group) {
    if (!pages.has(file)) pages.set(file, catalogHints(manifest, edition, page, group));
  }
  add(prefix ? "china" : "index", "home");
  for (const page of ["duel", "ranker"]) add(prefix + page, page);
  const bootstrap = path.join(root, "generated/catalog-bootstrap", edition);
  const { routes } = await readJson(path.join(bootstrap, "routes.json"));
  for (const { groupId, routeSlugs, cardIds } of routes) {
    const { records } = await readJson(path.join(bootstrap, "groups", groupId + ".json"));
    const factions = new Set(records.map(r => wikiVehicleFactionId(r.wikiSourceCardId ?? r.promoEntryId)));
    const group = { id: groupId, factions };
    add(prefix + "factions/" + groupId, "factions", group);
    for (const slug of [...routeSlugs, ...cardIds]) add(prefix + "vehicles/" + slug, "vehicles", group);
  }
  const entries = [...pages];
  for (let i = 0; i < entries.length; i += 24) {
    await Promise.all(entries.slice(i, i + 24).map(async ([name, hints]) => {
      const file = path.join(client, name + ".html");
      const html = await readFile(file, "utf8");
      await writeFile(file, insertHints(html, hints));
    }));
  }
  console.log(`Added resource hints to ${pages.size} ${edition} pages`);
}

if (import.meta.main) {
  await addCatalogHints("international");
  await addCatalogHints("china");
}
