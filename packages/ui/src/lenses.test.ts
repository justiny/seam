// P15's exit checks: the Lenses screen and its "Propose a change" form, in a browser.

import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import {
  applyPatch,
  type Bundle,
  type ContractVersion,
  loadContract,
  type Observation,
  rebuildIndex,
  validateContract,
  validatePatch,
} from "@seam/core";
import { startServer } from "@seam/server";
import { type Browser, chromium, type Page } from "playwright";
import { smallTargets, targets, violations } from "./browser.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const CONTRACT = join(".seam", "contracts", "plan-card.json");
const RUN = "20261214T224510122Z-hosted-5a5a5a5";
const BUILD = "5a5a5a5".padEnd(40, "0");
const CSS = "examples/checkout/src/components/plan-card.css";

const pilot = loadContract(join(repoRoot, CONTRACT));
assert.ok(pilot.ok);
const contract = pilot.contract;
const IDS = contract.requirements.map((r) => r.id);
const MAX = IDS.indexOf("features-max");

/** One observation of every requirement in the default scenario. The long list did not run. */
const observations: Observation[] = contract.requirements.map((r) => ({
  contract: contract.id,
  requirement: r.id,
  scenario: "checkout-default",
  check: r.kind,
  expected: `expected ${r.id}`,
  observed: `observed ${r.id}`,
  outcome: r.kind === "manual" ? "needs-person" : "pass",
  ...(r.kind === "token-binding" ? { evidence: `${CSS}:7` } : {}),
}));

const bundle: Bundle = {
  run: RUN,
  runner: "hosted",
  scanner: "0.1.0",
  inputs: {
    target: "https://example.test",
    build: BUILD,
    contracts: [
      { id: contract.id, revision: contract.revision, commit: BUILD, tokens: "7cb1cdf156c3" },
    ],
  },
  coverage: {
    checked: ["checkout-default"],
    notChecked: [{ scenario: "checkout-long-list", reason: "fixture missing" }],
  },
  observations,
};

/** The contract file's history: every requirement added, then the feature limit raised. */
const versions: ContractVersion[] = [
  {
    commit: "b".repeat(40),
    time: "2026-12-13T10:00:00.000Z",
    author: "Example Person",
    subject: "Raise the feature limit",
    text: JSON.stringify(contract),
  },
  {
    commit: "a".repeat(40),
    time: "2026-12-12T09:00:00.000Z",
    author: "Example Person",
    subject: "Add the contract",
    text: JSON.stringify({
      ...contract,
      revision: contract.revision - 1,
      requirements: contract.requirements.map((r) =>
        r.kind === "max-count" ? { ...r, max: r.max - 1 } : r,
      ),
    }),
  },
];

function sampleRoot(scanned = true): string {
  const root = mkdtempSync(join(tmpdir(), "seam-lenses-"));
  for (const path of [".seam", "tokens", "examples/checkout/src/components"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
  if (scanned) {
    mkdirSync(join(root, "seam-bundles"));
    writeFileSync(join(root, "seam-bundles", `${RUN}.json`), JSON.stringify(bundle));
    assert.equal(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok, true);
  }
  return root;
}

const servers: Server[] = [];
let browser: Browser;

async function serve(root: string): Promise<string> {
  const started = await startServer({ root, port: 0, contractVersions: () => versions });
  servers.push(started.server);
  return started.url;
}

before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  for (const server of servers) server.close();
});

async function open(
  url: string,
  query = "",
  viewport = { width: 1280, height: 900 },
): Promise<Page> {
  const context = await browser.newContext({ viewport, locale: "en-US", timezoneId: "UTC" });
  const page = await context.newPage();
  // The scan target does not exist. A blank page stands in for the product.
  await page.route("https://example.test/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>product</title><p>product</p>",
    }),
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${url}/lenses.html${query}`);
  await page.waitForSelector("seam-lenses[ready]");
  assert.deepEqual(errors, [], "the page threw");
  return page;
}

/** The cells of each row of one requirement's observation table. */
const observed = (page: Page, id: string) =>
  page
    .locator(`[data-requirement="${id}"] tbody tr`)
    .evaluateAll((rows) =>
      rows.map((row) =>
        [...row.children].map((cell) => (cell.textContent ?? "").trim()).join(" | "),
      ),
    );

const history = (page: Page, id: string) =>
  page.locator(`[data-requirement="${id}"] .seam-history li > span:first-child`).allTextContents();

// Exit check: each requirement shows its latest observation and its history.
test("inspect a requirement, follow its commit and return to the selected lens", async () => {
  const url = await serve(sampleRoot());
  const page = await open(url, "?component=plan-card&lens=structure&scenario=checkout-long-list");
  const address = page.url();
  await page.getByRole("link", { name: "Current agreement for features-max" }).press("Enter");
  await page.waitForSelector("seam-agreement[ready]");
  const direct = page.url();
  await page.reload();
  assert.equal(await page.locator("#requirement").inputValue(), "features-max");
  const text = await page.locator("seam-agreement").innerText();
  assert.match(text, /Pass\n/);
  assert.match(text, /Unverified · fixture missing/);
  assert.match(text, /token-swap/);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.deepEqual(await violations(page), []);
    assert.deepEqual(await smallTargets(page), []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.getByRole("link", { name: "Decision history for bbbbbbb" }).press("Enter");
  await page.getByRole("link", { name: "Back to agreement" }).press("Enter");
  await page.waitForSelector("seam-agreement[ready]");
  assert.equal(page.url(), direct);
  await page.getByRole("link", { name: "Back to Components" }).press("Enter");
  await page.waitForSelector("seam-lenses[ready]");
  assert.equal(page.url(), address);
  await page.close();
});

test("stale, pending and unrelated scans cannot verify a requirement, and absent captures are explicit", async () => {
  for (const mode of ["stale", "early", "pending", "unrelated", "missing"]) {
    const scan = structuredClone(bundle);
    const input = scan.inputs.contracts[0];
    const result = scan.observations[MAX];
    assert.ok(input && result);
    if (mode === "early") scan.run = RUN.replace("20261214", "20261211");
    if (mode === "stale") input.revision--;
    if (mode === "pending") scan.rollout = "pending";
    if (mode === "unrelated") scan.observations.splice(MAX, 1);
    if (mode === "missing") {
      result.outcome = "fail";
      result.evidence = "absent.png";
    }
    const root = sampleRoot(false);
    mkdirSync(join(root, "seam-bundles"));
    writeFileSync(join(root, "seam-bundles", `${scan.run}.json`), JSON.stringify(scan));
    assert.ok(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok);
    const url = await serve(root);
    const page = await browser.newPage();
    await page.goto(
      `${url}/agreement.html?component=plan-card&requirement=features-max&from=//example.test/drift.html`,
    );
    await page.waitForSelector("seam-agreement[ready]");
    if (mode === "missing") await page.getByText(/Capture unavailable/).waitFor();
    const text = await page.locator("seam-agreement").innerText();
    assert.doesNotMatch(text, /Pass\n|Back to Findings/, mode);
    assert.match(text, mode === "missing" ? /Fail\n/ : /Unverified/, mode);
    await page.close();
  }
});

test("each requirement shows its latest observation and its history", async () => {
  const page = await open(await serve(sampleRoot()), "?lens=structure");
  assert.deepEqual(
    // Structure groups requirements by part, so the order differs from the file's.
    (
      await page
        .locator("[data-requirement]")
        .evaluateAll((all) => all.map((a) => a.getAttribute("data-requirement")))
    ).sort(),
    [...IDS].sort(),
  );
  for (const requirement of contract.requirements) {
    const id = requirement.id;
    const result = requirement.kind === "manual" ? "Needs a person" : "Pass";
    assert.deepEqual(
      await observed(page, id),
      [
        `checkout-default | expected ${id} | observed ${id} | ${result} | `,
        // The scenario that did not run reads as not checked, never as a pass.
        "checkout-long-list |  |  | Not checked | fixture missing",
      ],
      id,
    );
    assert.equal(
      await page.locator(`[data-requirement="${id}"] caption`).textContent(),
      "Latest observation, build 5a5a5a5",
    );
    const expected =
      id === "features-max"
        ? [
            `Changed max in revision ${contract.revision}: Raise the feature limit`,
            `Added in revision ${contract.revision - 1}: Add the contract`,
          ]
        : [`Added in revision ${contract.revision - 1}: Add the contract`];
    assert.deepEqual(await history(page, id), expected, id);
  }
  assert.equal(
    await page
      .locator('[data-requirement="features-max"] .seam-history .seam-row-detail')
      .first()
      .textContent(),
    "Example Person, Dec 13, 10:00 AM, commit bbbbbbb",
  );
  // Structure maps parts to requirements and tokens.
  assert.deepEqual(await page.locator("[data-part] > .seam-part h2").allTextContents(), [
    "root",
    "price",
    "features",
    "action",
    "Whole component",
  ]);
  assert.equal(
    await page.locator('[data-part="root"] .seam-part .seam-mono').textContent(),
    "[data-seam='plan-card']",
  );
  assert.equal(
    await page.locator('[data-requirement="padding-binding"] > p.seam-mono').textContent(),
    "space.6 = 24px",
  );
  await page.close();
});

// Exit check: a patch from the form still validates after it is applied to the contract.
test("a patch from the form still validates after it is applied to the contract", async () => {
  const root = sampleRoot();
  const signed = readFileSync(join(root, CONTRACT), "utf8");
  const page = await open(await serve(root));
  await page.getByLabel("Requirement").selectOption("features-max");
  await page.getByLabel("Maximum").fill("8");
  await page.getByLabel("Why").fill("Team plans list eight features.");
  const patch = [
    { op: "test", path: `/requirements/${MAX}/id`, value: "features-max" },
    { op: "replace", path: `/requirements/${MAX}/max`, value: 8 },
    { op: "replace", path: "/revision", value: contract.revision + 1 },
  ];
  assert.deepEqual(JSON.parse((await page.locator(".seam-patch").textContent()) ?? ""), patch);

  await page.getByRole("button", { name: "Save proposal" }).click();
  await page.waitForFunction(() => document.querySelector("[role=status]")?.textContent !== "");
  const [file] = readdirSync(join(root, "seam-proposals"));
  assert.ok(file !== undefined);
  assert.equal(
    await page.locator("seam-lenses [role=status]").textContent(),
    `Saved as seam-proposals/${file}. The patched agreement is valid at revision ${contract.revision + 1}. Nothing signed has changed.`,
  );

  // The saved file, read back and applied by hand, gives a valid contract.
  const saved: unknown = JSON.parse(readFileSync(join(root, "seam-proposals", file), "utf8"));
  assert.ok(typeof saved === "object" && saved !== null && "patch" in saved);
  const read = validatePatch(saved.patch);
  assert.ok(read.ok);
  assert.deepEqual(read.patch, patch);
  const applied = applyPatch(JSON.parse(signed), read.patch);
  assert.ok(applied.ok);
  const valid = validateContract(applied.value);
  assert.ok(valid.ok, JSON.stringify(valid));
  assert.equal(valid.contract.revision, contract.revision + 1);
  const changed = valid.contract.requirements[MAX];
  assert.equal(changed?.kind === "max-count" && changed.max, 8);

  // The signed contract is untouched, and the proposal is listed on the page.
  assert.equal(readFileSync(join(root, CONTRACT), "utf8"), signed);
  // The status is written before the saved list is read again, so wait for the row.
  await page.locator("section[aria-labelledby=saved] seam-row").first().waitFor();
  assert.deepEqual(
    await page
      .locator("section[aria-labelledby=saved] seam-row")
      .evaluateAll((rows) => rows.map((r) => r.getAttribute("heading"))),
    ["Team plans list eight features."],
  );
  assert.equal(await page.locator("seam-lenses .seam-errors li").count(), 0);
  await page.close();
});

test("a change that would break the contract is refused with the reason, and nothing is saved", async () => {
  const root = sampleRoot();
  const page = await open(await serve(root));
  const errors = () => page.locator("seam-lenses .seam-errors li").allTextContents();
  const save = page.getByRole("button", { name: "Save proposal" });

  // Nothing changed and no reason given.
  await save.click();
  assert.deepEqual(await errors(), ["Change a value first.", "Say why the change is needed."]);

  // A pattern that is not a regular expression.
  await page.getByLabel("Requirement").selectOption("action-name");
  await page.getByLabel("Name pattern").fill("^Choose (");
  await page.getByLabel("Why").fill("Loosen the name.");
  await save.click();
  await page.waitForSelector(".seam-errors li");
  assert.equal((await errors()).length, 1);
  assert.match((await errors())[0] ?? "", /\(contract\/invalid-pattern\)$/);

  // A token that does not exist.
  await page.getByLabel("Requirement").selectOption("padding-binding");
  await page.getByLabel("Token").fill("space.99");
  await save.click();
  await page.waitForFunction(() =>
    document.querySelector(".seam-errors li")?.textContent?.includes("unknown-token"),
  );

  // An empty number.
  await page.getByLabel("Requirement").selectOption("features-max");
  await page.getByLabel("Maximum").fill("");
  await save.click();
  await page.waitForFunction(() =>
    document.querySelector(".seam-errors li")?.textContent?.includes("schema/"),
  );

  assert.equal(await page.locator("seam-lenses [role=status]").textContent(), "");
  assert.equal(existsSync(join(root, "seam-proposals")), false);
  await page.close();
});

test("Canvas shows a scenario from the scanned address, and says when one was not checked", async () => {
  const page = await open(await serve(sampleRoot()));
  const panel = page.locator("[role=tabpanel]:not([hidden])");
  assert.deepEqual(await panel.locator("[aria-pressed=true]").allTextContents(), [
    "checkout-default",
  ]);
  const frame = panel.locator("iframe");
  assert.equal(await frame.getAttribute("src"), "https://example.test/checkout?fixture=plans");
  assert.deepEqual(
    [
      await frame.getAttribute("width"),
      await frame.getAttribute("height"),
      await frame.getAttribute("sandbox"),
    ],
    ["1280", "800", "allow-scripts allow-same-origin"],
  );
  assert.match(
    (await panel.locator("p.seam-muted").textContent()) ?? "",
    /It is not a picture from the scan\. The latest scan checked build 5a5a5a5\.$/,
  );
  assert.equal(await panel.locator(".seam-notice").count(), 0);

  await panel.getByRole("button", { name: "checkout-long-list" }).click();
  assert.equal(
    await panel.locator("iframe").getAttribute("src"),
    "https://example.test/checkout?fixture=plans-long",
  );
  assert.equal(await panel.locator("iframe").getAttribute("width"), "390");
  assert.equal(
    await panel.locator(".seam-notice").textContent(),
    "The latest scan did not check this scenario: fixture missing.",
  );
  assert.ok((await panel.locator(".seam-facts").textContent())?.includes("Fixtureplans-long"));
  await page.close();
});

test("Code marks only the line a check recorded", async () => {
  const page = await open(await serve(sampleRoot()), "?lens=code");
  const css = page.locator(`[data-source="${CSS}"]`);
  assert.equal(
    await css.locator("p.seam-muted").textContent(),
    "1 line marked: line 7 for padding-binding.",
  );
  const marked = css.locator("li.seam-code-marked");
  assert.equal(await marked.count(), 1);
  assert.equal(await marked.locator("code").textContent(), "  padding: var(--space-6);");
  assert.equal(await marked.locator(".seam-code-mark").textContent(), "padding-binding");
  assert.equal(
    await css.locator("ol.seam-code > li").nth(6).getAttribute("class"),
    "seam-code-marked",
  );

  const code = page.locator('[data-source="examples/checkout/src/components/PlanCard.ts"]');
  assert.deepEqual(await code.locator("p.seam-muted").allTextContents(), [
    "The agreement names createPlanCard in this file.",
    "No check recorded a line in this file.",
  ]);
  assert.equal(await code.locator("li.seam-code-marked").count(), 0);
  assert.ok((await code.locator("ol.seam-code > li").count()) > 20);
  await page.close();
});

test("with no scan, every lens says so instead of showing a clean result", async () => {
  const page = await open(await serve(sampleRoot(false)));
  assert.equal(
    await page.locator("[role=tabpanel]:not([hidden]) .seam-notice").textContent(),
    "No scan yet, so there is no address to show this scenario from.",
  );
  assert.equal(await page.locator("iframe").count(), 0);
  await page.getByRole("tab", { name: "Structure" }).click();
  assert.equal(
    await page.locator('[data-requirement="axe-clean"] caption').textContent(),
    "Latest observation: no scan yet",
  );
  assert.deepEqual(await observed(page, "axe-clean"), [
    "checkout-default |  |  | Not checked | not in the latest scan",
    "checkout-long-list |  |  | Not checked | not in the latest scan",
  ]);
  assert.equal(await page.locator("seam-status[state=pass]").count(), 0);
  assert.deepEqual(await violations(page), []);
  await page.close();
});

test("every lens passes axe and keeps every target at 44 by 44 px, wide and narrow", async () => {
  const url = await serve(sampleRoot());
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const lens of ["canvas", "structure", "code"]) {
      const page = await open(url, `?lens=${lens}`, viewport);
      const where = `${lens} at ${viewport.width}px`;
      assert.equal(
        (await page.locator("[role=tab][aria-selected=true]").textContent())?.toLowerCase(),
        lens,
      );
      assert.deepEqual(await violations(page), [], where);
      assert.ok((await targets(page)).length >= 12, where);
      assert.deepEqual(await smallTargets(page), [], where);
      await page.close();
    }
  }
});

test("the lenses and the form work by keyboard alone", async () => {
  const root = sampleRoot();
  const page = await open(await serve(root));
  await page.getByRole("tab", { name: "Canvas" }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator("[role=tab][aria-selected=true]").textContent(), "Structure");
  assert.ok(await page.locator('[data-requirement="padding-binding"]').isVisible());
  await page.keyboard.press("ArrowRight");
  assert.ok(await page.locator("ol.seam-code").first().isVisible());

  // The form: choose a requirement, change a value, say why, save.
  await page.getByLabel("Requirement").focus();
  await page.keyboard.type("features-max");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(
      () => (document.activeElement as HTMLInputElement | null)?.labels?.[0]?.textContent,
    ),
    "Maximum",
  );
  assert.equal(
    await page.evaluate(
      () => getComputedStyle(document.activeElement ?? document.body).outlineStyle,
    ),
    "solid",
  );
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("7");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Seven fits the phone layout.");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Save proposal");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("[role=status]")?.textContent !== "");
  assert.equal(readdirSync(join(root, "seam-proposals")).length, 1);
  await page.close();
});

test("scenario and keyboard tab selection survive sharing, Back, Forward and reload", async () => {
  const url = await serve(sampleRoot());
  const page = await open(url, "?from=test", { width: 390, height: 844 });
  await page.getByRole("button", { name: "checkout-long-list" }).click();
  const canvas = page.url();
  await page.getByLabel("Why").fill("Unsaved reasoning");
  await page.getByRole("tab", { name: "Canvas" }).press("ArrowRight");
  const shared = new URL(page.url());
  assert.deepEqual(Object.fromEntries(shared.searchParams), {
    from: "test",
    component: "plan-card",
    lens: "structure",
    scenario: "checkout-long-list",
  });
  await page.goBack();
  assert.equal(page.url(), canvas);
  assert.equal(await page.getByLabel("Why").inputValue(), "Unsaved reasoning");
  assert.equal(await page.locator("[role=tab][aria-selected=true]").textContent(), "Canvas");
  await page.goBack();
  assert.equal(await page.locator("iframe").getAttribute("width"), "1280");
  await page.goForward();
  assert.equal(await page.locator("iframe").getAttribute("width"), "390");
  await page.goto(shared.href);
  await page.reload();
  await page.waitForSelector("seam-lenses[ready]");
  assert.equal(await page.locator("[role=tab][aria-selected=true]").textContent(), "Structure");
  await page.getByRole("tab", { name: "Canvas" }).click();
  assert.equal(await page.locator("iframe").getAttribute("width"), "390");
  await page.close();
});

test("long paths wrap while the fixed-size preview scrolls inside the phone", async () => {
  const page = await open(await serve(sampleRoot()), "?scenario=gone&lens=gone", {
    width: 390,
    height: 844,
  });
  await page.getByText(/This link names an unavailable/).waitFor();
  await page
    .locator("seam-lenses .seam-muted")
    .first()
    .evaluate((p) => p.append("x".repeat(180)));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.equal(
    await page.locator("iframe").evaluate((frame) => frame.getBoundingClientRect().width),
    1280,
  );
  assert.ok(
    await page.locator(".seam-frame").evaluate((frame) => frame.scrollWidth > frame.clientWidth),
  );
  await page.getByRole("tab", { name: "Code" }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.equal(await page.getByText(/This link names an unavailable/).isVisible(), false);
  await page.close();
});

test("an unavailable component offers a way back to a real component", async () => {
  const page = await open(await serve(sampleRoot()), "?component=removed");
  assert.ok(await page.getByText("This component is unavailable.").isVisible());
  await page.getByRole("link", { name: "View available components" }).click();
  await page.getByRole("heading", { name: "plan-card", exact: true }).waitFor();
  await page.close();
});

test("an agreement link without a component explains itself and offers Components", async () => {
  const page = await browser.newPage();
  await page.goto(`${await serve(sampleRoot())}/agreement.html`);
  await page.waitForSelector("seam-agreement[ready]");
  await page.getByRole("heading", { name: "No component chosen" }).waitFor();
  assert.doesNotMatch(await page.locator("seam-agreement").innerText(), /Error/);
  assert.match(await page.locator("[data-breadcrumb]").innerText(), /Components \/ Agreement$/i);
  assert.deepEqual(await violations(page), []);
  assert.deepEqual(await smallTargets(page), []);
  await page.getByRole("link", { name: "Available components" }).press("Enter");
  await page.waitForSelector("seam-lenses[ready]");
  await page.close();
});

test("Structure follows the selected scenario without replacing the local proposal", async () => {
  const page = await open(await serve(sampleRoot()), "?lens=structure", {
    width: 320,
    height: 844,
  });
  const inspector = page.locator(".seam-scenario");
  await page.getByLabel("Why").fill("Keep the choice visible");
  await inspector.getByRole("button", { name: "checkout-long-list" }).press("Enter");
  assert.equal(new URL(page.url()).searchParams.get("scenario"), "checkout-long-list");
  assert.equal(await inspector.locator("[aria-pressed=true]").textContent(), "checkout-long-list");
  assert.equal(
    await page.locator('[data-selected][data-scenario="checkout-long-list"]').count(),
    IDS.length,
  );
  assert.ok(await inspector.getByText("fixture missing").isVisible());
  const item = page.locator('[data-requirement="features-max"]');
  await item.locator("summary").press("Enter");
  assert.ok(await item.locator(".seam-history").isVisible());
  assert.equal(
    await item.locator(".seam-scroll").evaluate((n) => n.scrollWidth - n.clientWidth),
    0,
  );
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.deepEqual(await violations(page), []);
  assert.deepEqual(await smallTargets(page), []);
  await page.getByRole("tab", { name: "Canvas" }).click();
  assert.equal(await page.locator("iframe").getAttribute("width"), "390");
  await page.goBack();
  await page.goBack();
  assert.equal(await inspector.locator("[aria-pressed=true]").textContent(), "checkout-default");
  assert.equal(await page.getByLabel("Why").inputValue(), "Keep the choice visible");
  await page.close();
});

test("the component summary and rows agree on stale, ambiguous, pending and excepted checks", async () => {
  const url = await serve(sampleRoot());
  for (const mode of ["stale", "duplicate", "pending", "exception"]) {
    const page = await browser.newPage();
    await page.route("https://example.test/**", (r) => r.fulfill({ body: "" }));
    await page.route("**/api/lenses/plan-card", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const data = body.data;
      if (mode === "stale") data.scan.revision--;
      if (mode === "duplicate") data.observations.push(data.observations[MAX]);
      if (mode === "pending") data.scan.pending = true;
      if (mode === "exception") {
        data.scenarios[1].checked = true;
        data.observations.push({
          ...data.observations[MAX],
          scenario: "checkout-long-list",
          outcome: "fail",
          observed: "7",
        });
      }
      await route.fulfill({ json: body });
    });
    await page.goto(`${url}/lenses.html?lens=structure`);
    await page.waitForSelector("seam-lenses[ready]");
    const summary = await page.locator(".seam-component-summary").innerText();
    const passes = await page.locator(".seam-scenario-results seam-status[state=pass]").count();
    const eligible = observations.filter((o) => o.outcome === "pass").length;
    assert.equal(passes, mode === "exception" ? eligible : mode === "duplicate" ? eligible - 1 : 0);
    assert.ok(
      summary.startsWith(`${passes} of ${IDS.length * contract.scenarios.length} checks passed`),
      summary,
    );
    if (mode === "exception") {
      assert.match(summary, /1 failed.*signed exception/);
      // The row reads as it does on Findings. The summary still counts the failure.
      assert.equal(
        await page.locator(".seam-scenario-results seam-status[state=excepted]").count(),
        1,
      );
      assert.equal(await page.locator(".seam-scenario-results seam-status[state=fail]").count(), 0);
    }
    if (mode === "pending") assert.ok(summary.includes(`${eligible} awaiting rollout`));
    if (mode === "duplicate") assert.ok(summary.includes(`${IDS.length + 1} unverified`));
    await page.close();
  }
});

test("agreement selection keeps the scenario, return path and signed exception in scope", async () => {
  const scan = structuredClone(bundle);
  scan.coverage.checked.push("checkout-long-list");
  scan.coverage.notChecked = [];
  const limit = scan.observations[MAX];
  assert.ok(limit);
  scan.observations.push({
    ...limit,
    scenario: "checkout-long-list",
    outcome: "fail",
    expected: "≤5",
    observed: "7",
  });
  const root = sampleRoot(false);
  mkdirSync(join(root, "seam-bundles"));
  writeFileSync(join(root, "seam-bundles", `${RUN}.json`), JSON.stringify(scan));
  assert.ok(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok);
  const url = await serve(root);
  const from = "/lenses.html?component=plan-card&lens=structure&scenario=checkout-long-list";
  const query = new URLSearchParams({
    component: contract.id,
    scenario: "checkout-long-list",
    requirement: "padding-binding",
    from,
  });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  await page.goto(`${url}/agreement.html?${query}`);
  const options = page.getByRole("navigation", { name: "Requirements" });
  assert.equal(await options.locator("[aria-current]").textContent(), "padding-binding");
  assert.ok(await page.getByText("space.6 = 24px").isVisible());
  await options.getByRole("link", { name: "features-max" }).press("Enter");
  await page.waitForURL(/requirement=features-max/);
  await page.waitForSelector("seam-agreement[ready]");
  const results = page.locator(".agreement-result");
  assert.equal(await results.first().getAttribute("data-scenario"), "checkout-long-list");
  assert.equal(await results.first().locator("seam-status").textContent(), "Excepted");
  assert.equal(await results.first().locator(".agreement-exception").count(), 1);
  assert.equal(await results.last().locator(".agreement-exception").count(), 0);
  assert.equal(
    await page.getByRole("link", { name: "Back to Components" }).getAttribute("href"),
    from,
  );
  for (const width of [1360, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(await violations(page), []);
    assert.deepEqual(await smallTargets(page), []);
  }
  await page
    .getByRole("combobox", { name: "Requirement" })
    .selectOption("keyboard-and-screen-reader");
  await page.waitForURL(/requirement=keyboard-and-screen-reader/);
  await page.waitForSelector("seam-agreement[ready]");
  assert.equal(await page.locator('seam-status[state="needs-person"]').count(), 1);
  assert.equal(new URL(page.url()).searchParams.get("scenario"), "checkout-long-list");
  assert.equal(new URL(page.url()).searchParams.get("from"), from);
  await page.close();
});

test("a removed requirement cannot silently select another agreement", async () => {
  const url = await serve(sampleRoot());
  const page = await browser.newPage();
  await page.goto(`${url}/agreement.html?component=plan-card&requirement=removed`);
  await page.waitForSelector("seam-agreement[ready]");
  assert.ok(
    await page.getByText("This requirement is unavailable in the current agreement.").isVisible(),
  );
  assert.equal(
    await page.locator(".agreement-result, .agreement-options [aria-current]").count(),
    0,
  );
  assert.equal(
    await page.getByRole("link", { name: "Component overview" }).getAttribute("href"),
    "/lenses.html?component=plan-card",
  );
  await page.close();
});
