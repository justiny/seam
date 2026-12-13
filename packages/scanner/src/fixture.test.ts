// P5's exit checks, run against the real pilot fixture: built, served and scanned in Chromium.

import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { type Bundle, validateBundle } from "@seam/core";
import { renderScenarios } from "./rendered.ts";
import { scan } from "./scan.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const fixtureRoot = join(repoRoot, "examples", "checkout");

let target = "";
let server: ChildProcess | undefined;

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, "127.0.0.1", done));
  const address = probe.address();
  assert.ok(typeof address === "object" && address !== null);
  await new Promise<void>((done) => probe.close(() => done()));
  return address.port;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body: unknown = await response.json();
  return body;
}

before(async () => {
  execFileSync("npm", ["run", "build", "--silent"], { cwd: fixtureRoot, stdio: "ignore" });
  const port = await freePort();
  server = spawn(process.execPath, ["scripts/serve.ts", String(port)], {
    cwd: fixtureRoot,
    stdio: "ignore",
  });
  target = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      await fetchJson(`${target}/seam-build.json`);
      return;
    } catch {
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  throw new Error("the fixture server did not start");
});
after(() => server?.kill());

async function scanFixture(root = repoRoot): Promise<Bundle> {
  const result = await scan({
    root,
    target,
    runner: "local",
    time: new Date(),
    commit: "0".repeat(40),
    fetchJson,
    render: renderScenarios,
  });
  assert.deepEqual(result.ok ? [] : result.errors, []);
  assert.ok(result.ok);
  assert.deepEqual(validateBundle(result.bundle), { ok: true, bundle: result.bundle });
  return result.bundle;
}

function find(bundle: Bundle, requirement: string, scenario: string) {
  const found = bundle.observations.find(
    (o) => o.requirement === requirement && o.scenario === scenario,
  );
  assert.ok(found, `no observation for ${requirement} in ${scenario}`);
  return found;
}

test("the fixture's planted faults are measured and everything else passes", async () => {
  const bundle = await scanFixture();
  assert.deepEqual(bundle.coverage, {
    checked: ["checkout-default", "checkout-long-list"],
    notChecked: [],
  });

  // Exit check: padding fails in checkout-default, expected 24px, observed 20px.
  const padding = find(bundle, "padding-rendered", "checkout-default");
  assert.deepEqual(
    [padding.check, padding.expected, padding.observed, padding.outcome],
    ["style-equals-token", "24px", "20px", "fail"],
  );
  assert.equal(padding.evidence, "plan-card--padding-rendered--checkout-default.png");

  // Exit check: max-count fails in checkout-long-list, seven items against a maximum of six.
  const features = find(bundle, "features-max", "checkout-long-list");
  assert.deepEqual([features.expected, features.observed, features.outcome], ["<= 6", "7", "fail"]);
  assert.equal(find(bundle, "features-max", "checkout-default").outcome, "pass");

  // Exit check: min-size passes on the action button.
  for (const scenario of bundle.coverage.checked) {
    const size = find(bundle, "target-size", scenario);
    assert.equal(size.outcome, "pass", `${scenario}: ${size.observed}`);
    assert.match(size.observed, /^\d+(\.\d+)?x44$/);
  }

  assert.equal(find(bundle, "price-largest", "checkout-default").outcome, "pass");

  // Four rendered requirements in each of two scenarios. Binding and manual are not rendered checks.
  assert.equal(bundle.observations.length, 8);
  assert.deepEqual(
    bundle.observations
      .filter((o) => o.outcome === "fail")
      .map((o) => `${o.requirement} ${o.scenario}`),
    [
      "padding-rendered checkout-default",
      "padding-rendered checkout-long-list",
      "features-max checkout-long-list",
    ],
  );
});

// Exit check: a scenario with a broken locator is reported as notChecked.
test("a scenario with a broken locator is reported as not checked", async () => {
  const root = mkdtempSync(join(tmpdir(), "seam-broken-locator-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  mkdirSync(join(root, "tokens"));
  cpSync(join(repoRoot, "tokens", "tokens.json"), join(root, "tokens", "tokens.json"));
  const path = join(root, ".seam", "scenarios.json");
  const list: unknown = JSON.parse(readFileSync(path, "utf8"));
  assert.ok(Array.isArray(list));
  const [first, ...rest] = list;
  writeFileSync(
    path,
    JSON.stringify([
      { ...first, locator: "[data-seam='plan-card'][data-tier='enterprise']" },
      ...rest,
    ]),
  );

  const bundle = await scanFixture(root);
  assert.deepEqual(bundle.coverage.checked, ["checkout-long-list"]);
  assert.deepEqual(bundle.coverage.notChecked, [
    {
      scenario: "checkout-default",
      reason: "locator [data-seam='plan-card'][data-tier='enterprise'] matched nothing within 5s",
    },
  ]);
  assert.ok(bundle.observations.every((o) => o.scenario === "checkout-long-list"));
});

// Exit check: three runs in a row give identical observations.
test("three scans of the fixture give identical observations", async () => {
  const first = await scanFixture();
  for (const again of [await scanFixture(), await scanFixture()]) {
    assert.deepEqual(again.observations, first.observations);
    assert.deepEqual(again.coverage, first.coverage);
  }
});

test("the fixture's text is drawn in the bundled font", async () => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${target}/checkout?fixture=plans`);
    await page.locator("[data-seam='plan-card']").first().waitFor();
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts]
        .filter((face) => face.status === "loaded")
        .map((face) => face.family);
    });
    assert.ok(loaded.length > 0 && loaded.every((family) => family.includes("Inter")), `${loaded}`);
  } finally {
    await browser.close();
  }
});
