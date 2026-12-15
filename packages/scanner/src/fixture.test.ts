// P5's exit checks, run against the real pilot fixture: built, served and scanned in Chromium.

import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import {
  type Bundle,
  deriveFindings,
  gateBundle,
  loadContract,
  summariseFindings,
  validateBundle,
} from "@seam/core";
import { renderScenarios } from "./rendered.ts";
import { scan } from "./scan.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

/** The signed contract's revision, read so that a contract change does not break these tests. */
const REVISION: number = JSON.parse(
  readFileSync(join(repoRoot, ".seam", "contracts", "plan-card.json"), "utf8"),
).revision;

/** The signed feature limit, read so that a contract change does not break these tests. */
const LIMIT: number = JSON.parse(
  readFileSync(join(repoRoot, ".seam", "contracts", "plan-card.json"), "utf8"),
).requirements.find((each: { id: string }) => each.id === "features-max").max;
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

test("a planted padding fault is measured and everything else passes", async () => {
  const bundle = await scanVariantBundle({ padding: "20px" });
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
  assert.deepEqual(
    [features.expected, features.observed, features.outcome],
    [`<= ${LIMIT}`, "7", "fail"],
  );
  assert.equal(find(bundle, "features-max", "checkout-default").outcome, "pass");

  // Exit check: min-size passes on the action button.
  for (const scenario of bundle.coverage.checked) {
    const size = find(bundle, "target-size", scenario);
    assert.equal(size.outcome, "pass", `${scenario}: ${size.observed}`);
    // The height is the signed minimum, which a contract change may raise.
    assert.match(size.observed, /^\d+(\.\d+)?x\d+(\.\d+)?$/);
  }

  assert.equal(find(bundle, "price-largest", "checkout-default").outcome, "pass");

  // Exit check (P6): the fixture's `padding: 20px` fails binding as a literal.
  const binding = find(bundle, "padding-binding", "checkout-default");
  assert.deepEqual(
    [binding.check, binding.expected, binding.observed, binding.outcome],
    ["token-binding", "space.6", "literal 20px", "fail"],
  );
  assert.match(binding.evidence ?? "", /^examples\/checkout\/src\/components\/plan-card\.css:\d+$/);

  // P7: the button's accessible name, an axe run and the manual requirement.
  const name = find(bundle, "action-name", "checkout-default");
  assert.deepEqual(
    [name.check, name.expected, name.observed, name.outcome],
    ["accessible-name", "name matches /^Choose (Starter|Pro|Team)$/", '"Choose Pro"', "pass"],
  );
  assert.equal(find(bundle, "action-name", "checkout-long-list").observed, '"Choose Team"');
  const axe = find(bundle, "axe-clean", "checkout-default");
  assert.deepEqual([axe.check, axe.observed, axe.outcome], ["axe", "no axe violations", "pass"]);
  const manual = find(bundle, "keyboard-and-screen-reader", "checkout-default");
  assert.deepEqual(
    [manual.check, manual.expected, manual.observed, manual.outcome],
    ["manual", `attested for revision ${REVISION}`, "missing: no attestation", "needs-person"],
  );

  // Eight requirements in each of two scenarios.
  assert.equal(bundle.observations.length, 16);
  assert.deepEqual(
    bundle.observations.filter((o) => o.outcome === "needs-person").map((o) => o.requirement),
    ["keyboard-and-screen-reader", "keyboard-and-screen-reader"],
  );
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

// P8 exit check: the faulty fixture yields the expected open findings.
test("a scan of the faulty fixture yields five open findings", async () => {
  const bundle = await scanVariantBundle({ padding: "20px" });
  const findings = deriveFindings(summariseFindings([bundle]), {
    pullRequests: [],
    contracts: [],
    dismissed: [],
  });
  assert.deepEqual(
    findings.map((f) => `${f.state} ${f.key} | ${f.failed.expected} | ${f.failed.observed}`),
    [
      `open plan-card/features-max/checkout-long-list/max-count | <= ${LIMIT} | 7`,
      "open plan-card/padding-binding/checkout-default/token-binding | space.6 | literal 20px",
      "open plan-card/padding-binding/checkout-long-list/token-binding | space.6 | literal 20px",
      "open plan-card/padding-rendered/checkout-default/style-equals-token | 24px | 20px",
      "open plan-card/padding-rendered/checkout-long-list/style-equals-token | 24px | 20px",
    ],
  );
});

// P9: the fixture as it stands. Its padding is bound to the token, and the long list is excepted.
test("the fixture passes the gate: one failure, covered by a signed exception", async () => {
  const bundle = await scanFixture();
  assert.deepEqual(
    bundle.observations
      .filter((o) => o.outcome === "fail")
      .map((o) => `${o.requirement} ${o.scenario}`),
    ["features-max checkout-long-list"],
  );
  for (const requirement of ["padding-binding", "padding-rendered"]) {
    assert.equal(find(bundle, requirement, "checkout-default").outcome, "pass");
  }
  const contract = loadContract(join(repoRoot, ".seam", "contracts", "plan-card.json"));
  assert.ok(contract.ok);
  const gate = gateBundle(bundle, [contract.contract]);
  assert.equal(gate.clear, true);
  assert.deepEqual(
    gate.excepted.map((e) => e.observation.requirement),
    ["features-max"],
  );
  const findings = deriveFindings(summariseFindings([bundle]), {
    pullRequests: [],
    contracts: [contract.contract],
    dismissed: [],
  });
  assert.deepEqual(
    findings.map((f) => `${f.state} ${f.key}`),
    ["excepted plan-card/features-max/checkout-long-list/max-count"],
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

test("the site root links to every scenario in the signed list", async () => {
  const response = await fetch(`${target}/`);
  assert.equal(response.status, 200);
  const html = await response.text();
  const scenarios: unknown = JSON.parse(
    readFileSync(join(repoRoot, ".seam", "scenarios.json"), "utf8"),
  );
  assert.ok(Array.isArray(scenarios) && scenarios.length > 0);
  for (const scenario of scenarios) {
    // Relative, so the link works under a path prefix.
    const href = `${String(scenario.route).slice(1)}?fixture=${scenario.fixture}`;
    assert.ok(html.includes(`href="${href}"`), `no link to ${href}`);
    assert.equal((await fetch(`${target}/${href}`)).status, 200);
  }
});

// P11: a static host may serve the build under a path, as GitHub Pages does.
test("the fixture scans the same when it is served under a path prefix", async () => {
  const site = mkdtempSync(join(tmpdir(), "seam-prefixed-"));
  cpSync(join(fixtureRoot, "dist"), join(site, "seam"), { recursive: true });
  const port = await freePort();
  const prefixed = spawn(process.execPath, ["scripts/serve.ts", String(port), site], {
    cwd: fixtureRoot,
    stdio: "ignore",
  });
  try {
    const prefixedTarget = `http://127.0.0.1:${port}/seam`;
    await waitFor(prefixedTarget);
    const result = await scan({
      root: repoRoot,
      target: prefixedTarget,
      runner: "local",
      time: new Date(),
      commit: "0".repeat(40),
      fetchJson,
      render: renderScenarios,
    });
    assert.deepEqual(result.ok ? [] : result.errors, []);
    assert.ok(result.ok);
    const atRoot = await scanFixture();
    assert.deepEqual(result.bundle.coverage, atRoot.coverage);
    assert.deepEqual(result.bundle.observations, atRoot.observations);
  } finally {
    prefixed.kill();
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
interface Variant {
  /** Replaces the root's padding in the stylesheet. The default plants the pilot's fault. */
  padding?: string;
  /** Edits the built component script. */
  script?: (js: string) => string;
  /** Runs in the variant's repo root before the scan, to add signed files. */
  prepare?: (root: string) => void;
}

async function scanVariantBundle({ padding = "20px", script, prepare }: Variant): Promise<Bundle> {
  const css = readFileSync(join(repoRoot, cssPath), "utf8");
  const rootPadding = /(\[data-seam="plan-card"\] \{[^}]*?\n {2}padding: )[^;]+;/;
  assert.match(css, rootPadding, "the root's padding declaration has moved");
  const variant = css.replace(rootPadding, `$1${padding};`);

  const root = mkdtempSync(join(tmpdir(), "seam-variant-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  mkdirSync(join(root, "tokens"));
  cpSync(join(repoRoot, "tokens", "tokens.json"), join(root, "tokens", "tokens.json"));
  mkdirSync(join(root, cssPath, ".."), { recursive: true });
  writeFileSync(join(root, cssPath), variant);

  const dist = join(root, "dist");
  cpSync(join(fixtureRoot, "dist"), dist, { recursive: true });
  writeFileSync(join(dist, "plan-card.css"), variant);
  if (script !== undefined) {
    const built = join(dist, "assets", "components", "PlanCard.js");
    const js = readFileSync(built, "utf8");
    const edited = script(js);
    assert.notEqual(edited, js, "the script edit changed nothing");
    writeFileSync(built, edited);
  }
  prepare?.(root);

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
    assert.deepEqual(result.ok ? [] : result.errors, []);
    assert.ok(result.ok);
    return result.bundle;
  } finally {
    variantServer.kill();
  }
}

const show = (bundle: Bundle, requirement: string) => {
  const o = find(bundle, requirement, "checkout-default");
  return `${o.outcome}: ${o.observed}`;
};

async function scanVariant(padding: string): Promise<{ binding: string; rendered: string }> {
  const bundle = await scanVariantBundle({ padding });
  return { binding: show(bundle, "padding-binding"), rendered: show(bundle, "padding-rendered") };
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

// P7's exit checks.

const LABEL = "action.textContent = `Choose ${plan.name}`;";

// Exit check: removing the button's label fails accessible-name.
// Exit check: axe findings on the fixture appear in the bundle with rule ids.
test("removing the button's label fails accessible-name, and axe names the rule", async () => {
  const bundle = await scanVariantBundle({ script: (js) => js.replace(LABEL, "") });
  assert.equal(show(bundle, "action-name"), "fail: no accessible name");
  assert.equal(show(bundle, "axe-clean"), "fail: button-name");
  for (const requirement of ["action-name", "axe-clean"]) {
    const o = find(bundle, requirement, "checkout-default");
    assert.equal(o.evidence, `plan-card--${requirement}--checkout-default.png`);
  }
  // A failure is a finding like any other.
  const keys = summariseFindings([bundle]).map((record) => record.key);
  assert.ok(keys.includes("plan-card/axe-clean/checkout-default/axe"));
  assert.ok(keys.includes("plan-card/action-name/checkout-default/accessible-name"));
});

test("a label that does not match the pattern fails with the name it has", async () => {
  const bundle = await scanVariantBundle({
    script: (js) => js.replace(LABEL, 'action.textContent = "Buy";'),
  });
  assert.equal(show(bundle, "action-name"), 'fail: "Buy"');
  assert.equal(show(bundle, "axe-clean"), "pass: no axe violations");
});

test("an aria-label is what the accessibility tree reports", async () => {
  const bundle = await scanVariantBundle({
    script: (js) => js.replace(LABEL, `${LABEL} action.setAttribute("aria-label", "Choose Pro");`),
  });
  assert.equal(show(bundle, "action-name"), 'pass: "Choose Pro"');
});

function attest(root: string, contractRevision: number): void {
  const directory = join(root, ".seam", "attestations", "plan-card");
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, "keyboard-and-screen-reader.json"),
    JSON.stringify({
      by: "example-tester",
      date: "2026-12-01",
      method: "VoiceOver in Safari, keyboard only",
      contractRevision,
    }),
  );
}

test("an attestation for the current contract revision passes the manual requirement", async () => {
  const bundle = await scanVariantBundle({ prepare: (root) => attest(root, REVISION) });
  assert.equal(
    show(bundle, "keyboard-and-screen-reader"),
    "pass: attested by example-tester on 2026-12-01: VoiceOver in Safari, keyboard only",
  );
});

// Exit check: an attestation for an older contract revision is reported as stale.
test("an attestation for an older contract revision is reported as stale", async () => {
  const bundle = await scanVariantBundle({ prepare: (root) => attest(root, REVISION - 1) });
  const o = find(bundle, "keyboard-and-screen-reader", "checkout-default");
  assert.deepEqual(
    [o.outcome, o.expected, o.observed, o.evidence],
    [
      "needs-person",
      `attested for revision ${REVISION}`,
      `stale: attested for revision ${REVISION - 1} by example-tester on 2026-12-01`,
      ".seam/attestations/plan-card/keyboard-and-screen-reader.json",
    ],
  );
  // Needing a person is not a failure, so it is not a finding.
  assert.ok(
    !summariseFindings([bundle]).some((r) => r.requirement === "keyboard-and-screen-reader"),
  );
});
