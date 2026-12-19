import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ARMOR_ORIGIN } from "../../lib/public-site-topology.mjs";
import { SIGUA_WIKI_ORIGIN } from "../../lib/wiki-source.ts";

const client = path.resolve(import.meta.dirname, "../../dist/client");
const wikiBlob = /^\/assets\/runtime-probe\/blob\/([a-f0-9]{64})\.bin$/u;
const digest = data => createHash("sha256").update(data).digest("hex");

export function warmTargets(html, manifest, models = []) {
  const files = Object.values(manifest).map(entry => entry.file);
  const site = [
    html.match(/href="\/(assets\/index-[\w-]+\.css)"/u)?.[1],
    ...["framework", "CatalogApp", "RuntimeVehicleViewer"].map(
      name => files.find(file => file.startsWith("assets/" + name + "-") && file.endsWith(".js")),
    ),
  ];
  if (site.some(file => !/^assets\/[\w-]+\.(js|css)$/u.test(file))) {
    throw Error("Missing critical assets in this build");
  }
  if (!Array.isArray(models) || models.length > 6 ||
      models.some(file => typeof file !== "string" || !wikiBlob.test(file))) {
    throw Error("Expected up to six content-addressed Wiki model paths");
  }
  return [
    ...site.map(file => ({ url: new URL("/" + file, ARMOR_ORIGIN), file })),
    ...[...new Set(models)].map(file => ({
      url: new URL(file, SIGUA_WIKI_ORIGIN), hash: file.match(wikiBlob)[1],
    })),
  ];
}

export async function warmAssets(modelList = process.env.SIGUA_DEPLOY_MODEL_LIST) {
  const html = await readFile(path.join(client, "index.html"), "utf8");
  const manifest = JSON.parse(await readFile(path.join(client, ".vite/manifest.json"), "utf8"));
  const models = modelList ? JSON.parse(await readFile(modelList, "utf8")) : [];
  const targets = warmTargets(html, manifest, models);
  for (const { url, file, hash } of targets) {
    const expected = hash ?? digest(await readFile(path.join(client, file)));
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30000) });
    if (response.status !== 200 || digest(new Uint8Array(await response.arrayBuffer())) !== expected) {
      throw Error("Published asset does not match " + url.pathname);
    }
    const status = response.headers.get("eo-cache-status") ?? "unknown";
    console.log("Public asset", status, url.pathname);
  }
}

if (import.meta.main) await warmAssets();
