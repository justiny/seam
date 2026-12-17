// A fictional day at a large company, loaded into the real screens. Nothing here is a test: it
// answers "what does Seam look like at volume?" before anything is redesigned for it.
//
//   node packages/ui/src/large-day.ts            serve it at http://127.0.0.1:4190
//   node packages/ui/src/large-day.ts --report   measure each screen and save screenshots
//
// Every person, component, scan and pull request is generated. It is the same every run.

import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Bundle, FakeGitHub, type Observation, rebuildIndex } from "@seam/core";
import { type RuleMerge, type SignedChange, startServer } from "@seam/server";

const repoRoot = resolve(import.meta.dirname, "../../..");
const sha = (seed: string) => createHash("sha1").update(seed).digest("hex");
const day = (daysAgo: number, hour: number, minute = 0) =>
  new Date(Date.UTC(2026, 11, 17 - daysAgo, hour, minute)).toISOString();

const AREAS = ["checkout", "account", "search", "catalog", "support", "onboarding"] as const;
const KINDS = [
  "button",
  "text-field",
  "select",
  "checkbox",
  "radio-group",
  "modal",
  "toast",
  "card",
  "table",
  "tabs",
  "banner",
  "tooltip",
  "pagination",
  "date-picker",
] as const;
/** Kinds whose keyboard behavior a person has to try by hand. */
const BY_HAND = new Set(["select", "radio-group", "modal", "table", "tabs", "date-picker"]);
const PEOPLE = {
  appearance: ["maya", "tomas", "ines", "priya"],
  behavior: ["luis", "dana", "kofi", "wei"],
  accessibility: ["noor", "sam", "aiko"],
};
/** The person looking at the screens. She signs for appearance in four of the six areas. */
export const VIEWER = "maya";

interface Component {
  id: string;
  area: string;
  kind: string;
  index: number;
  owners: Record<keyof typeof PEOPLE, string[]>;
}

const components: Component[] = AREAS.flatMap((area, a) =>
  KINDS.map((kind, k) => ({
    id: `${area}-${kind}`,
    area,
    kind,
    index: a * KINDS.length + k,
    owners: {
      // Two people per concern per product area, rotating through each group.
      appearance: [0, 1].map((n) => PEOPLE.appearance[(Math.floor(a / 2) * 2 + n) % 4] ?? "maya"),
      behavior: [0, 1].map((n) => PEOPLE.behavior[(a + n) % 4] ?? "luis"),
      accessibility: [0, 1].map((n) => PEOPLE.accessibility[(a + n) % 3] ?? "noor"),
    },
  })),
);

function contract(component: Component, minimum = 44, bump = 0) {
  const { id, area, kind, index, owners } = component;
  return {
    id,
    revision: 1 + (index % 7) + bump,
    source: {
      code: `src/${area}/${kind}.ts#create`,
      tokens: "tokens/tokens.json",
      styles: [`src/${area}/${kind}.css`],
      parts: {
        root: `[data-seam='${id}']`,
        action: `[data-seam='${id}'] [data-seam-part='action']`,
      },
    },
    owners,
    scenarios: [`${id}-desktop`, `${id}-mobile`],
    outOfScope: [],
    requirements: [
      {
        id: "padding-binding",
        kind: "token-binding",
        part: "root",
        property: "padding",
        token: "space.6",
      },
      {
        id: "padding-rendered",
        kind: "style-equals-token",
        part: "root",
        property: "padding",
        token: "space.6",
      },
      { id: "target-size", kind: "min-size", part: "action", width: minimum, height: minimum },
      { id: "action-name", kind: "accessible-name", part: "action", pattern: "^.+$" },
      { id: "axe-clean", kind: "axe" },
      ...(BY_HAND.has(kind)
        ? [
            {
              id: "keyboard",
              kind: "manual",
              statement: `The ${kind.replace("-", " ")} can be used by keyboard alone and announces its state.`,
            },
          ]
        : []),
    ],
    exceptions: [],
  };
}

const scenarios = components.flatMap(({ id, area }) =>
  (["desktop", "mobile"] as const).map((size) => ({
    id: `${id}-${size}`,
    route: `/${area}`,
    locator: `[data-seam='${id}']`,
    state: "default",
    fixture: area,
    viewport: size === "desktop" ? "1280x800" : "390x844",
    theme: "light",
  })),
);

// One cause, many findings: every surface in the first 38 components now renders 20px of
// padding where the agreement says 24px.
const drifted = new Set(components.filter((c) => c.index < 38).map((c) => c.id));
const shortToday = new Set(components.filter((c) => c.index % 9 === 4).map((c) => c.id));
const shortYesterday = new Set(components.filter((c) => c.index % 14 === 4).map((c) => c.id));
const unnamed = new Set(components.filter((c) => c.index % 21 === 11).map((c) => c.id));
const axeFails = new Set(components.filter((c) => c.index % 28 === 17).map((c) => c.id));
const unchecked = new Set(components.filter((c) => c.index % 6 === 5).map((c) => `${c.id}-mobile`));

function scan(run: string, today: boolean): Bundle {
  const build = sha(run);
  const observations: Observation[] = [];
  for (const { id } of components) {
    for (const size of ["desktop", "mobile"]) {
      const scenario = `${id}-${size}`;
      if (unchecked.has(scenario)) continue;
      const add = (requirement: string, check: string, expected: string, observed: string) =>
        observations.push({
          contract: id,
          requirement,
          scenario,
          check,
          expected,
          observed,
          outcome: expected === observed ? "pass" : "fail",
        });
      add("padding-binding", "token-binding", "space.6", "space.6");
      add(
        "padding-rendered",
        "style-equals-token",
        "24px",
        today && drifted.has(id) ? "20px" : "24px",
      );
      const short = (today ? shortToday : shortYesterday).has(id) && size === "mobile";
      add("target-size", "min-size", "44x44", short ? "44x40" : "44x44");
      add("action-name", "accessible-name", "a name", unnamed.has(id) ? "no name" : "a name");
      add(
        "axe-clean",
        "axe",
        "0 violations",
        today && axeFails.has(id) ? "2 violations" : "0 violations",
      );
    }
  }
  return {
    run,
    runner: "hosted",
    scanner: "0.1.0",
    inputs: {
      target: "https://northwind.example",
      build,
      contracts: components.map((c) => ({
        id: c.id,
        revision: contract(c).revision,
        commit: build,
        tokens: "7cb1cdf156c3",
      })),
    },
    coverage: {
      checked: scenarios.map((s) => s.id).filter((s) => !unchecked.has(s)),
      notChecked: [...unchecked].map((scenario) => ({ scenario, reason: "fixture unavailable" })),
    },
    observations,
  };
}

const path = (id: string) => `.seam/contracts/${id}.json`;
const text = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const owners = { allowOverlap: false, owners: PEOPLE, agents: ["seam-bot"] };
const rules = ["checkout-card", "account-card", "search-card"].map((id) => ({
  name: `token-swap-${id}`,
  agent: "seam-bot",
  action: "merge",
  conditions: { contract: id, change: "literal-to-token", rendered: "unchanged" },
  signedBy: ["tomas", "luis"],
}));

/** A repo root holding the generated signed files and two scans, indexed. */
function root(): string {
  const dir = mkdtempSync(join(tmpdir(), "seam-large-day-"));
  mkdirSync(join(dir, ".seam/contracts"), { recursive: true });
  mkdirSync(join(dir, ".seam/rules"));
  cpSync(join(repoRoot, "tokens"), join(dir, "tokens"), { recursive: true });
  for (const c of components) writeFileSync(join(dir, path(c.id)), text(contract(c)));
  for (const rule of rules) writeFileSync(join(dir, `.seam/rules/${rule.name}.json`), text(rule));
  writeFileSync(join(dir, ".seam/scenarios.json"), text(scenarios));
  writeFileSync(join(dir, ".seam/owners.json"), text(owners));
  mkdirSync(join(dir, "seam-bundles"));
  for (const bundle of [
    scan(`20261216T090000000Z-hosted-${sha("yesterday").slice(0, 7)}`, false),
    scan(`20261217T090000000Z-hosted-${sha("today").slice(0, 7)}`, true),
  ])
    writeFileSync(join(dir, "seam-bundles", `${bundle.run}.json`), JSON.stringify(bundle));
  const indexed = rebuildIndex(join(dir, "seam.db"), join(dir, "seam-bundles"));
  if (!indexed.ok) throw new Error(`The generated scans are not valid: ${JSON.stringify(indexed)}`);
  return dir;
}

/** The day's open pull requests, with the reviews each already has. */
function github(): FakeGitHub {
  const open: { number: number; url: string; title: string; body: string }[] = [];
  const fake = new FakeGitHub(open);
  fake.viewerPerson = { login: VIEWER, bot: false };
  for (const c of components) fake.files.set(`main:${path(c.id)}`, text(contract(c)));
  for (const rule of rules) fake.files.set(`main:.seam/rules/${rule.name}.json`, text(rule));
  fake.files.set("main:.seam/owners.json", text(owners));
  fake.files.set("main:.seam/scenarios.json", text(scenarios));

  let number = 300;
  const propose = (
    title: string,
    author: string,
    changed: Record<string, string>,
    signed: string[],
    body = "",
  ) => {
    number += 1;
    const headSha = sha(`head-${number}`);
    const url = `https://github.example/northwind/design-system/pull/${number}`;
    open.push({ number, url, title, body });
    for (const [file, content] of Object.entries(changed))
      fake.files.set(`${headSha}:${file}`, content);
    fake.details.set(number, {
      number,
      title,
      body,
      url,
      author: { login: author, bot: author === "seam-bot" },
      headSha,
      changedFiles: Object.keys(changed),
      reviews: signed.map((login, n) => ({
        login,
        bot: false,
        state: "APPROVED" as const,
        commitId: headSha,
        submittedAt: day(0, 10 + n, number % 60),
      })),
      baseRef: "main",
      open: true,
    });
  };
  const byId = new Map(components.map((c) => [c.id, c]));
  const raise = (id: string) => {
    const c = byId.get(id);
    if (c === undefined) throw new Error(`no component ${id}`);
    return { [path(id)]: text(contract(c, 48, 1)) };
  };

  // Thirteen single-component proposals, each with the signatures it already has.
  for (const [id, author, signed] of [
    ["checkout-button", "luis", ["luis"]],
    ["checkout-select", "dana", ["dana", "noor"]],
    ["checkout-tabs", "luis", []],
    ["account-button", "dana", ["dana", "maya"]],
    ["account-modal", "kofi", ["kofi"]],
    ["account-pagination", "dana", ["sam"]],
    ["search-button", "kofi", ["kofi", "ines"]],
    ["search-select", "wei", []],
    ["catalog-button", "wei", ["wei", "priya", "aiko"]],
    ["catalog-tabs", "wei", ["ines"]],
    ["support-button", "luis", ["luis"]],
    ["support-modal", "dana", []],
    ["onboarding-button", "kofi", ["kofi", "tomas"]],
  ] as const)
    propose(`Raise the minimum ${id.replace(/-/g, " ")} target to 48px`, author, raise(id), [
      ...signed,
    ]);

  // One decision that touches twelve contracts at once.
  propose(
    "Raise every checkout and account button-like target to 48px",
    "luis",
    Object.assign(
      {},
      ...["button", "select", "checkbox", "radio-group", "tabs", "pagination"].flatMap((kind) =>
        ["checkout", "account"].map((area) => raise(`${area}-${kind}`)),
      ),
    ),
    ["luis"],
  );
  // Changes to files no single contract owns.
  propose("Add Priya to the appearance owners", "tomas", { ".seam/owners.json": text(owners) }, [
    "tomas",
  ]);
  propose(
    "Let seam-bot restore tokens on the catalog card",
    "tomas",
    {
      ".seam/rules/token-swap-catalog-card.json": text({
        ...rules[0],
        name: "token-swap-catalog-card",
        conditions: { contract: "catalog-card", change: "literal-to-token", rendered: "unchanged" },
      }),
    },
    [],
  );
  propose("Add tablet scenarios for search", "wei", { ".seam/scenarios.json": text(scenarios) }, [
    "wei",
  ]);

  // Code fixes that name the finding they close. They change no signed file.
  const fix = (id: string, requirement: string, check: string, author: string) =>
    propose(
      `Fix ${requirement.replace("-", " ")} on ${id.replace(/-/g, " ")}`,
      author,
      { [`src/${id.replace("-", "/")}.css`]: "/* fixed */\n" },
      [],
      `Seam-Finding: ${id}/${requirement}/${id}-mobile/${check}`,
    );
  for (const id of [...shortToday].slice(0, 4)) fix(id, "target-size", "min-size", "kofi");
  for (const id of [...drifted].slice(0, 3))
    fix(id, "padding-rendered", "style-equals-token", "seam-bot");
  return fake;
}

/** A month of merged changes to signed files, and merges the bot made under a rule. */
function history(fake: FakeGitHub): { changes: SignedChange[]; merges: RuleMerge[] } {
  const authors = [...PEOPLE.appearance, ...PEOPLE.behavior, ...PEOPLE.accessibility];
  const changes: SignedChange[] = Array.from({ length: 140 }, (_, n) => {
    const c = components[(n * 13) % components.length] ?? components[0];
    const commit = sha(`change-${n}`);
    const pull = {
      number: 100 + n,
      url: `https://github.example/northwind/design-system/pull/${100 + n}`,
      body: "",
    };
    if (n % 5 !== 0) fake.commitPulls.set(commit, [pull]);
    return {
      commit,
      time: day(Math.floor(n / 5), 9 + (n % 8), (n * 7) % 60),
      author: authors[n % authors.length] ?? "maya",
      subject:
        n % 6 === 0
          ? "Update the scenario list"
          : `Change the ${c?.id.replace(/-/g, " ")} agreement`,
      files: [n % 6 === 0 ? ".seam/scenarios.json" : path(c?.id ?? "checkout-button")],
    };
  });
  const merges: RuleMerge[] = Array.from({ length: 36 }, (_, n) => ({
    commit: sha(`merge-${n}`),
    time: day(Math.floor(n / 2), 14 + (n % 3), (n * 11) % 60),
    author: "seam-bot",
    subject: `Restore space.6 on the ${["checkout", "account", "search"][n % 3]} card`,
    rule: rules[n % 3]?.name ?? "token-swap-checkout-card",
    signedBy: ["tomas", "luis"],
  }));
  return { changes, merges };
}

export async function serveLargeDay(port: number) {
  const fake = github();
  const { changes, merges } = history(fake);
  return startServer({
    root: root(),
    port,
    github: fake,
    signedChanges: () => changes,
    ruleMerges: () => merges,
    contractVersions: () => [],
  });
}

if (import.meta.main) {
  process.env.SEAM_PROJECT_NAME ??= "Northwind design system";
  const report = process.argv.includes("--report");
  // The findings and who owns each product area, for a design sketch to group.
  if (process.argv.includes("--data")) {
    const { url, server } = await serveLargeDay(0);
    const { data } = await (await fetch(`${url}/api/findings`)).json();
    server.close();
    const day = {
      viewer: VIEWER,
      owners: Object.fromEntries(
        components.filter((c) => c.kind === "button").map((c) => [c.area, c.owners]),
      ),
      findings: (
        data.findings as {
          contract: string;
          requirement: string;
          scenario: string;
          state: string;
          firstFailedRun: string;
          failed: { expected: string; observed: string };
        }[]
      ).map((f) => ({
        contract: f.contract,
        requirement: f.requirement,
        scenario: f.scenario,
        state: f.state,
        since: f.firstFailedRun.slice(0, 8),
        expected: f.failed.expected,
        observed: f.failed.observed,
      })),
    };
    console.log(`globalThis.LARGE_DAY = ${JSON.stringify(day)};`);
    process.exit(0);
  }
  const { url, server } = await serveLargeDay(report ? 0 : 4190);
  if (!report) {
    console.log(`A fictional large-company day at ${url}`);
    console.log(
      `${components.length} components, ${scenarios.length} scenarios. You are ${VIEWER}. Nothing here is real.`,
    );
  } else {
    const { chromium } = await import("playwright");
    const out = resolve(process.argv[process.argv.indexOf("--report") + 1] ?? "large-day-report");
    mkdirSync(out, { recursive: true });
    const browser = await chromium.launch();
    const rows: Record<string, string | number>[] = [];
    for (const [name, route, element] of [
      ["overview", "/", "seam-overview"],
      ["findings", "/drift.html", "seam-drift"],
      ["reviews", "/contract.html", "seam-contract"],
      ["review-one", "/contract.html?pull=314", "seam-contract"],
      ["components", "/lenses.html", "seam-lenses"],
      ["history", "/ledger.html", "seam-ledger"],
      ["activity", "/ledger.html?view=activity", "seam-ledger"],
    ] as const) {
      for (const [width, height] of [
        [1360, 900],
        [390, 844],
      ] as const) {
        const context = await browser.newContext({
          viewport: { width, height },
          locale: "en-US",
          timezoneId: "UTC",
        });
        const page = await context.newPage();
        const errors: string[] = [];
        let calls = 0;
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("request", (request) => {
          if (new URL(request.url()).pathname.startsWith("/api/")) calls += 1;
        });
        const started = Date.now();
        await page.goto(url + route);
        const ready = await page
          .waitForSelector(`${element}[ready]`, { timeout: 30_000 })
          .then(() => true)
          .catch(() => false);
        const ms = Date.now() - started;
        await page.waitForTimeout(300);
        await page.screenshot({ path: join(out, `${name}-${width}.png`) });
        rows.push({
          screen: name,
          width,
          ready: ready ? "yes" : "no",
          ms,
          apiCalls: calls,
          ...(await page.evaluate(() => ({
            headline: document.querySelector("h1")?.textContent?.trim().slice(0, 90) ?? "",
            screensTall:
              Math.round((document.documentElement.scrollHeight / innerHeight) * 10) / 10,
            rows: document.querySelectorAll("seam-row").length,
            tabStops: document.querySelectorAll("a[href], button, input, select, textarea, summary")
              .length,
            sideways: document.documentElement.scrollWidth > innerWidth ? "yes" : "no",
          }))),
          errors: errors.join("; ").slice(0, 200),
        });
        await context.close();
      }
    }
    await browser.close();
    writeFileSync(join(out, "metrics.json"), text(rows));
    console.table(rows);
  }
  if (report) server.close();
}
