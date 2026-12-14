// P5's exit checks, run against the real pilot fixture: built, served and scanned in Chromium.

import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { type Bundle, deriveFindings, summariseFindings, validateBundle } from "@seam/core";
import { renderScenarios } from "./rendered.ts";
import { scan } from "./scan.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const fixtureRoot = join(repoRoot, "examples", "checkout");

const cssPath = join("examples", "checkout", "src", "components", "plan-card.css");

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

async function waitFor(url: string): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      await fetchJson(`${url}/seam-build.json`);
      return;
    } catch {
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  throw new Error("the fixture server did not start");
}

before(async () => {
  execFileSync("npm", ["run", "build", "--silent"], { cwd: fixtureRoot, stdio: "ignore" });
  const port = await freePort();
  server = spawn(process.execPath, ["scripts/serve.ts", String(port)], {
    cwd: fixtureRoot,
    stdio: "ignore",
  });
  target = `http://127.0.0.1:${port}`;
  await waitFor(target);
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

  // Exit check (P6): the fixture's `padding: 20px` fails binding as a literal.
  const binding = find(bundle, "padding-binding", "checkout-default");
  assert.deepEqual(
    [binding.check, binding.expected, binding.observed, binding.outcome],
    ["token-binding", "space.6", "literal 20px", "fail"],
  );
  assert.match(binding.evidence ?? "", /^examples\/checkout\/src\/components\/plan-card\.css:\d+$/);

  // Four rendered requirements and one binding in each of two scenarios. Manual is P7's.
  assert.equal(bundle.observations.length, 10);
  assert.deepEqual(
    bundle.observations
      .filter((o) => o.outcome === "fail")
      .map((o) => `${o.requirement} ${o.scenario}`),
    [
      "padding-binding checkout-default",
      "padding-rendered checkout-default",
      "padding-binding checkout-long-list",
      "padding-rendered checkout-long-list",
      "features-max checkout-long-list",
    ],
  );
});

// P8 exit check: the fixture yields the expected open findings.
test("a scan of the fixture yields five open findings", async () => {
  const bundle = await scanFixture();
  const findings = deriveFindings(summariseFindings([bundle]), {
    pullRequests: [],
    contracts: [],
    dismissed: [],
  });
  assert.deepEqual(
    findings.map((f) => `${f.state} ${f.key} | ${f.failed.expected} | ${f.failed.observed}`),
    [
      "open plan-card/features-max/checkout-long-list/max-count | <= 6 | 7",
      "open plan-card/padding-binding/checkout-default/token-binding | space.6 | literal 20px",
      "open plan-card/padding-binding/checkout-long-list/token-binding | space.6 | literal 20px",
      "open plan-card/padding-rendered/checkout-default/style-equals-token | 24px | 20px",
      "open plan-card/padding-rendered/checkout-long-list/style-equals-token | 24px | 20px",
    ],
  );
});

// Exit check: a scenario with a broken locator is reported as notChecked.
test("a scenario with a broken locator is reported as not checked", async () => {
  const root = mkdtempSync(join(tmpdir(), "seam-broken-locator-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  mkdirSync(join(root, "tokens"));
  cpSync(join(repoRoot, "tokens", "tokens.json"), join(root, "tokens", "tokens.json"));
  cpSync(join(repoRoot, cssPath), join(root, cssPath), { recursive: true });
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

// P6's exit checks: the same component with four ways of writing its padding. Each variant is a
// copy of the built fixture and of the repo's signed files, with one declaration changed.
async function scanVariant(padding: string): Promise<{ binding: string; rendered: string }> {
  const css = readFileSync(join(repoRoot, cssPath), "utf8");
  assert.ok(css.includes("padding: 20px;"), "the planted fault has moved");
  const variant = css.replace("padding: 20px;", `padding: ${padding};`);

  const root = mkdtempSync(join(tmpdir(), "seam-variant-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  mkdirSync(join(root, "tokens"));
  cpSync(join(repoRoot, "tokens", "tokens.json"), join(root, "tokens", "tokens.json"));
  mkdirSync(join(root, cssPath, ".."), { recursive: true });
  writeFileSync(join(root, cssPath), variant);

  const dist = join(root, "dist");
  cpSync(join(fixtureRoot, "dist"), dist, { recursive: true });
  writeFileSync(join(dist, "plan-card.css"), variant);

  const port = await freePort();
  const variantServer = spawn(process.execPath, ["scripts/serve.ts", String(port), dist], {
    cwd: fixtureRoot,
    stdio: "ignore",
  });
  const variantTarget = `http://127.0.0.1:${port}`;
  try {
    await waitFor(variantTarget);
    const result = await scan({
      root,
      target: variantTarget,
      runner: "local",
      time: new Date(),
      commit: "0".repeat(40),
      fetchJson,
      render: renderScenarios,
    });
    assert.ok(result.ok);
    const show = (requirement: string) => {
      const o = find(result.bundle, requirement, "checkout-default");
      return `${o.outcome}: ${o.observed}`;
    };
    return { binding: show("padding-binding"), rendered: show("padding-rendered") };
  } finally {
    variantServer.kill();
  }
}

test("padding: 20px fails binding as a literal, and fails rendered", async () => {
  assert.deepEqual(await scanVariant("20px"), {
    binding: "fail: literal 20px",
    rendered: "fail: 20px",
  });
});

test("padding: var(--space-5) fails binding as another token", async () => {
  assert.deepEqual(await scanVariant("var(--space-5)"), {
    binding: "fail: other token space.5",
    rendered: "fail: 20px",
  });
});

test("padding: 24px fails binding while the rendered check passes", async () => {
  assert.deepEqual(await scanVariant("24px"), {
    binding: "fail: literal 24px",
    rendered: "pass: 24px",
  });
});

test("padding: var(--space-6) passes both", async () => {
  assert.deepEqual(await scanVariant("var(--space-6)"), {
    binding: "pass: space.6",
    rendered: "pass: 24px",
  });
});
