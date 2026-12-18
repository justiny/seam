import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import type { Contract, Requirement, Scenario, Tokens } from "@seam/core";
import { type RenderResult, renderScenarios, scenarioUrl } from "./rendered.ts";

// A small page that plays the target. Each test asks for the card it needs through ?card=.
const cards: Record<string, string> = {
  good: `<article data-seam="card" data-seam-part="root" style="padding: 24px; color: #1f4fd8">
    <h2 data-seam-part="title" style="font-size: 20px">Pro</h2>
    <p data-seam-part="price" style="font-size: 32px">$24</p>
    <ul data-seam-part="features"><li>a</li><li>b</li></ul>
    <button data-seam-part="action" style="width: 120px; height: 44px">Choose</button>
  </article>`,
  bad: `<article data-seam="card" data-seam-part="root" style="padding: 20px; color: red">
    <h2 data-seam-part="title" style="font-size: 32px">Pro</h2>
    <p data-seam-part="price" style="font-size: 32px">$24</p>
    <ul data-seam-part="features"><li>a</li><li>b</li><li>c</li></ul>
    <button data-seam-part="action" style="width: 120px; height: 43.5px; padding: 0; border: 0">Choose</button>
  </article>`,
  twice: `<article data-seam="card" data-seam-part="root"></article>
    <article data-seam="card" data-seam-part="root"></article>`,
  none: `<p>No card here.</p>`,
  unnamed: `<article data-seam="card" data-seam-part="root">
    <button data-seam-part="action"></button>
    <img data-seam-part="title" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
  </article>`,
  named: `<article data-seam="card" data-seam-part="root" aria-label="Pro plan">
    <button data-seam-part="action" aria-label="Choose Pro">Choose</button>
    <span data-seam-part="title" aria-hidden="true">Hidden</span>
  </article>`,
  // Code nobody has marked up for Seam, as in a library someone else owns.
  unmarked: `<button class="btn" aria-label="Save" style="box-sizing: border-box; width: 120px; height: 48px">
    <svg class="btn__icon" width="16" height="16" style="display: block"></svg>Save</button>`,
  bare: `<article data-seam="card" data-seam-part="root" style="padding: 24px"></article>`,
};

let target = "";
const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const card = cards[url.searchParams.get("fixture") ?? ""];
  if (url.pathname !== "/page" || card === undefined) {
    response.writeHead(404).end("Not found");
    return;
  }
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><html lang="en"><title>t</title><body style="margin:0">${card}`);
});

before(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(typeof address === "object" && address !== null);
  target = `http://127.0.0.1:${address.port}`;
});
after(() => server.close());

const tokens: Tokens = {
  revision: "000000000000",
  tree: { space: { "6": "24px" }, color: { accent: "#1f4fd8" } },
};

const requirements: Requirement[] = [
  {
    id: "padding",
    kind: "style-equals-token",
    part: "root",
    property: "padding",
    token: "space.6",
  },
  {
    id: "colour",
    kind: "style-equals-token",
    part: "root",
    property: "color",
    token: "color.accent",
  },
  { id: "target-size", kind: "min-size", part: "action", width: 44, height: 44 },
  { id: "features-max", kind: "max-count", part: "features", selector: "li", max: 2 },
  { id: "price-largest", kind: "largest-text", part: "price", than: ["title", "action"] },
  // Not rendered checks. They must leave no observation here.
  {
    id: "padding-binding",
    kind: "token-binding",
    part: "root",
    property: "padding",
    token: "space.6",
  },
  { id: "by-hand", kind: "manual", statement: "Works by keyboard." },
];

function scenario(fixture: string, overrides: Partial<Scenario> = {}): Scenario {
  return {
    id: `card-${fixture}`,
    route: "/page",
    locator: "[data-seam='card']",
    state: "default",
    fixture,
    viewport: "800x600",
    theme: "light",
    ...overrides,
  };
}

test("unsupported states never count as coverage of the default page", async () => {
  const hover = scenario("good", { state: "hover" });
  const result = await render([hover]);
  assert.deepEqual(result.checked, []);
  assert.deepEqual(result.observations, []);
  assert.deepEqual(result.notChecked, [
    { scenario: hover.id, reason: "unsupported scenario state: hover" },
  ]);
});

function contract(
  scenarios: Scenario[],
  list: Requirement[] = requirements,
  parts?: Record<string, string>,
): Contract {
  return {
    id: "card",
    revision: 1,
    source: { code: "card.ts", tokens: "tokens.json", ...(parts === undefined ? {} : { parts }) },
    owners: { appearance: ["a"], behavior: ["a"], accessibility: ["a"] },
    scenarios: scenarios.map((s) => s.id),
    requirements: list,
  };
}

function render(
  scenarios: Scenario[],
  list?: Requirement[],
  at = target,
  parts?: Record<string, string>,
): Promise<RenderResult> {
  return renderScenarios({
    target: at,
    scenarios,
    contracts: [{ contract: contract(scenarios, list, parts), tokens }],
  });
}

const rows = (result: RenderResult) =>
  result.observations.map((o) => `${o.requirement}: ${o.outcome} | ${o.expected} | ${o.observed}`);

test("the scenario URL is target, route and the fixture name", () => {
  assert.equal(scenarioUrl("http://x.test/", scenario("good")), "http://x.test/page?fixture=good");
  // A route's own query is kept, as a Storybook story's address needs.
  assert.equal(
    scenarioUrl("http://x.test", scenario("default", { route: "/iframe.html?id=button--default" })),
    "http://x.test/iframe.html?id=button--default&fixture=default",
  );
});

test("a card that meets every requirement passes each rendered check", async () => {
  const result = await render([scenario("good")]);
  assert.deepEqual(result.checked, ["card-good"]);
  assert.deepEqual(result.notChecked, []);
  assert.deepEqual(rows(result), [
    "padding: pass | 24px | 24px",
    "colour: pass | rgb(31, 79, 216) | rgb(31, 79, 216)",
    "target-size: pass | >= 44x44 | 120x44",
    "features-max: pass | <= 2 | 2",
    "price-largest: pass | price larger than title, action | price 32px; title 20px, action 13.33px",
  ]);
  assert.deepEqual(result.artifacts, []);
  assert.ok(result.observations.every((o) => o.evidence === undefined));
  assert.deepEqual(
    [...new Set(result.observations.map((o) => o.check))],
    ["style-equals-token", "min-size", "max-count", "largest-text"],
  );
});

test("a card that breaks every requirement fails each one, with a screenshot", async () => {
  const result = await render([scenario("bad")]);
  assert.deepEqual(rows(result), [
    "padding: fail | 24px | 20px",
    "colour: fail | rgb(31, 79, 216) | rgb(255, 0, 0)",
    "target-size: fail | >= 44x44 | 120x43.5",
    "features-max: fail | <= 2 | 3",
    "price-largest: fail | price larger than title, action | price 32px; title 32px, action 13.33px",
  ]);
  assert.deepEqual(
    result.artifacts.map((artifact) => artifact.name),
    result.observations.map((o) => `card--${o.requirement}--card-bad.png`),
  );
  assert.deepEqual(
    result.observations.map((o) => o.evidence),
    result.artifacts.map((artifact) => artifact.name),
  );
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  assert.ok(result.artifacts.every((artifact) => artifact.data.subarray(0, 4).equals(png)));
});

test("a part the page does not have fails its requirement", async () => {
  const result = await render([scenario("bare")]);
  assert.deepEqual(rows(result), [
    "padding: pass | 24px | 24px",
    "colour: fail | rgb(31, 79, 216) | rgb(0, 0, 0)",
    'target-size: fail | part "action" | part "action" not found',
    'features-max: fail | part "features" | part "features" not found',
    'price-largest: fail | part "price" | part "price" not found',
  ]);
});

test("a token that does not resolve fails instead of passing", async () => {
  const result = await render(
    [scenario("good")],
    [{ id: "p", kind: "style-equals-token", part: "root", property: "padding", token: "space.9" }],
  );
  assert.deepEqual(rows(result), ["p: fail | token space.9 | token space.9 does not resolve"]);
});

// INV-6: a scenario that did not run is not checked, and leaves no observation.
test("a locator that matches nothing is reported as not checked", async () => {
  const result = await render([scenario("none")]);
  assert.deepEqual(result.checked, []);
  assert.deepEqual(result.notChecked, [
    { scenario: "card-none", reason: "locator [data-seam='card'] matched nothing within 5s" },
  ]);
  assert.deepEqual(result.observations, []);
});

test("a locator that matches two elements is reported as not checked", async () => {
  const result = await render([scenario("twice")]);
  assert.deepEqual(result.notChecked, [
    {
      scenario: "card-twice",
      reason: "locator [data-seam='card'] matched 2 elements; it must match exactly one",
    },
  ]);
  assert.deepEqual(result.observations, []);
});

test("a page that will not load is reported as not checked", async () => {
  const missing = await render([scenario("no-such-card")]);
  assert.match(missing.notChecked[0]?.reason ?? "", /^cannot load .*HTTP 404$/);

  const down = await render([scenario("good")], undefined, "http://127.0.0.1:9");
  assert.match(down.notChecked[0]?.reason ?? "", /^cannot load http:\/\/127\.0\.0\.1:9\/page/);
  assert.deepEqual(down.observations, []);
});

test("one scenario failing to load does not stop the others", async () => {
  const result = await render([scenario("none"), scenario("good")]);
  assert.deepEqual(result.checked, ["card-good"]);
  assert.deepEqual(
    result.notChecked.map((entry) => entry.scenario),
    ["card-none"],
  );
  assert.equal(result.observations.length, 5);
});

test("a contract is only checked in the scenarios it names", async () => {
  const good = scenario("good");
  const result = await renderScenarios({
    target,
    scenarios: [good, scenario("bad")],
    contracts: [{ contract: contract([good]), tokens }],
  });
  assert.deepEqual(result.checked, ["card-good", "card-bad"]);
  assert.deepEqual([...new Set(result.observations.map((o) => o.scenario))], ["card-good"]);
});

test("the viewport and theme of the scenario are applied", async () => {
  const wide = scenario("good", { id: "wide", viewport: "1280x800" });
  const narrow = scenario("good", { id: "narrow", viewport: "390x844", theme: "dark" });
  const size: Requirement[] = [{ id: "w", kind: "min-size", part: "root", width: 1, height: 1 }];
  const result = await render([wide, narrow], size);
  assert.deepEqual(
    result.observations.map((o) => o.observed.split("x")[0]),
    ["1280", "390"],
  );
});

test("three runs in a row give identical observations", async () => {
  const scenarios = [scenario("good"), scenario("bad"), scenario("none")];
  const first = await render(scenarios);
  for (const again of [await render(scenarios), await render(scenarios)]) {
    assert.deepEqual(again.observations, first.observations);
    assert.deepEqual(again.checked, first.checked);
    assert.deepEqual(again.notChecked, first.notChecked);
  }
});

// P7: the accessibility tree and axe.

const a11y: Requirement[] = [
  { id: "action-name", kind: "accessible-name", part: "action", pattern: "^Choose \\w+$" },
  { id: "axe-clean", kind: "axe" },
];

test("an accessible name comes from the accessibility tree, so aria-label wins over text", async () => {
  const result = await render([scenario("named")], a11y);
  assert.deepEqual(rows(result), [
    'action-name: pass | name matches /^Choose \\w+$/ | "Choose Pro"',
    "axe-clean: pass | no axe violations | no axe violations",
  ]);
  assert.deepEqual(
    result.observations.map((o) => o.check),
    ["accessible-name", "axe"],
  );
});

test("a button with no name fails both checks, and axe lists the rules by id", async () => {
  const result = await render([scenario("unnamed")], a11y);
  assert.deepEqual(rows(result), [
    "action-name: fail | name matches /^Choose \\w+$/ | no accessible name",
    "axe-clean: fail | no axe violations | button-name, image-alt",
  ]);
  assert.deepEqual(
    result.artifacts.map((artifact) => artifact.name),
    ["card--action-name--card-unnamed.png", "card--axe-clean--card-unnamed.png"],
  );
});

test("in unmarked code, root is what the locator found and a part is found by its selector", async () => {
  const unmarked: Requirement[] = [
    { id: "size", kind: "min-size", part: "root", width: 44, height: 44 },
    { id: "name", kind: "accessible-name", part: "root", pattern: "^Save$" },
    { id: "icon", kind: "min-size", part: "icon", width: 16, height: 16 },
    { id: "variant", kind: "min-size", part: "primary", width: 44, height: 44 },
    { id: "label", kind: "min-size", part: "label", width: 1, height: 1 },
  ];
  const at = [scenario("unmarked", { locator: ".btn" })];
  // With no selectors, only root exists.
  assert.deepEqual(rows(await render(at, unmarked)), [
    "size: pass | >= 44x44 | 120x48",
    'name: pass | name matches /^Save$/ | "Save"',
    'icon: fail | part "icon" | part "icon" not found',
    'variant: fail | part "primary" | part "primary" not found',
    'label: fail | part "label" | part "label" not found',
  ]);
  // The contract's selectors find a part inside the root, or name the root itself. One that
  // matches nothing, or is not a selector, leaves the part unfound.
  const parts = { icon: ".btn__icon", primary: ".btn", label: ".btn__label, [" };
  assert.deepEqual(rows(await render(at, unmarked, target, parts)), [
    "size: pass | >= 44x44 | 120x48",
    'name: pass | name matches /^Save$/ | "Save"',
    "icon: pass | >= 16x16 | 16x16",
    "variant: pass | >= 44x44 | 120x48",
    'label: fail | part "label" | part "label" not found',
  ]);
});

test("a marked part wins over the contract's selector", async () => {
  const size: Requirement[] = [{ id: "s", kind: "min-size", part: "action", width: 1, height: 1 }];
  const result = await render([scenario("good")], size, target, { action: "h2" });
  assert.deepEqual(rows(result), ["s: pass | >= 1x1 | 120x44"]);
});

test("the root's own name can be required, and a hidden or missing part has none", async () => {
  const names: Requirement[] = [
    { id: "root-name", kind: "accessible-name", part: "root", pattern: "^Pro plan$" },
    { id: "hidden", kind: "accessible-name", part: "title", pattern: "." },
    { id: "absent", kind: "accessible-name", part: "price", pattern: "." },
  ];
  assert.deepEqual(rows(await render([scenario("named")], names)), [
    'root-name: pass | name matches /^Pro plan$/ | "Pro plan"',
    "hidden: fail | name matches /./ | no accessible name",
    'absent: fail | part "price" | part "price" not found',
  ]);
});

test("axe is scoped to the component, not the page around it", async () => {
  // The test page has no <main> and no <h1>, which axe reports for a whole page.
  const result = await render([scenario("good")], [{ id: "axe-clean", kind: "axe" }]);
  assert.deepEqual(rows(result), ["axe-clean: pass | no axe violations | no axe violations"]);
});
