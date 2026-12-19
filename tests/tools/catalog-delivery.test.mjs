import assert from "node:assert/strict";
import test from "node:test";
import { catalogHints, insertHints } from "../../tools/perf/catalog-hints.mjs";
import { warmTargets } from "../../tools/deploy/warm-assets.mjs";

const manifest = {
  "generated/catalog-bootstrap/china/index.json": { file: "assets/index-123.js" },
  "generated/catalog-bootstrap/china/routes.json": { file: "assets/routes-123.js" },
  "generated/catalog-bootstrap/china/groups/ekeqie.json": { file: "assets/ekeqie-123.js" },
  "generated/china-catalog-index.json": { file: "assets/full-123.js", imports: ["dep"] },
  dep: { file: "assets/dep-123.js" },
};
const group = { id: "ekeqie", factions: ["tlf", "tlf"] };
const paths = hints => hints.data.map(url => new URL(url).pathname);

test("home and faction links request only their edition and visible data", () => {
  const home = catalogHints(manifest, "china", "home");
  assert.deepEqual(home.modules, ["assets/index-123.js"]);
  assert.deepEqual(paths(home), ["/data/factions/catalog.json"]);
  const faction = catalogHints(manifest, "china", "factions", group);
  assert.deepEqual(faction.modules, ["assets/index-123.js", "assets/ekeqie-123.js"]);
  assert.deepEqual(paths(faction), [
    "/data/factions/catalog.json", "/data/vehicles/faction-presentation/tlf.json",
    "/data/vehicles/community-aliases.json",
  ]);
  const detail = catalogHints(manifest, "china", "vehicles", group);
  assert.ok(detail.modules.includes("assets/routes-123.js"));
  assert.deepEqual(detail.data, faction.data);
});

test("ranking and duel share presentation data without loading vehicle mechanics", () => {
  for (const page of ["duel", "ranker"]) {
    const hints = catalogHints(manifest, "china", page);
    assert.deepEqual(hints.modules, ["assets/full-123.js", "assets/dep-123.js"]);
    assert.deepEqual(paths(hints), [
      "/data/factions/catalog.json", "/data/vehicles/presentation.json",
      "/data/vehicles/community-aliases.json",
    ]);
  }
});

test("hints preserve existing links and do not change the application body", () => {
  const hints = catalogHints(manifest, "china", "home");
  const html = '<head><link rel="modulepreload" href="/assets/index-123.js"/></head><body>catalog</body>';
  const result = insertHints(html, hints);
  assert.equal(insertHints(result, hints), result);
  assert.equal(result.match(/index-123/g).length, 1);
  assert.match(result, /as="fetch".*crossorigin="anonymous"/u);
  assert.ok(result.endsWith("</head><body>catalog</body>"));
  assert.throws(() => insertHints(html, { modules: [], data: ['" invalid'] }));
});

test("deployment warm-up stays on hashed public files and caps model requests", () => {
  const html = '<head><link href="/assets/index-789.css"/></head>';
  const chunks = ["framework", "CatalogApp", "RuntimeVehicleViewer"].map(name => ({ file: "assets/" + name + "-123.js" }));
  const model = "/assets/runtime-probe/blob/" + "a".repeat(64) + ".bin";
  const targets = warmTargets(html, chunks, [model, model]);
  assert.equal(targets.length, 5);
  assert.equal(targets.at(-1).url.pathname, model);
  for (const invalid of ["/admin", "//example.org/bad", model + "?x=1", model + "/../"]) {
    assert.throws(() => warmTargets(html, chunks, [invalid]));
  }
  assert.throws(() => warmTargets(html, chunks, Array(7).fill(model)));
  assert.throws(() => warmTargets(html, [], []));
});
