import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type Bundle, type Contract, loadContract, loadScenarios, type Scenario } from "@seam/core";
import { renderScenarios, scan, scenarioUrl, writeBundle } from "@seam/scanner";
import { chromium } from "playwright";
import { buildPilot } from "./build.ts";
import { serve } from "./serve.ts";

const root = resolve(import.meta.dirname, "../..");
const pilot = ".seam/pilots/reconciliation";

export function cleanCommit(cwd: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  if (git("status", "--porcelain", "--untracked-files=all"))
    throw new Error("Commit or set aside local changes before attributing evidence to HEAD.");
  return git("rev-parse", "HEAD");
}

// Present only the pilot to the regular workspace loader. Never edit the checkout.
function stage(dir: string) {
  for (const [source, destination] of [
    [`${pilot}/contract.json`, ".seam/contracts/reconciliation.json"],
    [`${pilot}/scenarios.json`, ".seam/scenarios.json"],
    ["tokens/tokens.json", "tokens/tokens.json"],
    ["examples/reconciliation/src/app.css", "examples/reconciliation/src/app.css"],
  ] as const) {
    mkdirSync(dirname(join(dir, destination)), { recursive: true });
    copyFileSync(join(root, source), join(dir, destination));
  }
}

// Replay the same fixtures for context. Row count has no agreed pass threshold.
async function countRows(target: string, scenarios: Scenario[]) {
  const browser = await chromium.launch();
  const counts = new Map<string, number>();
  try {
    for (const s of scenarios) {
      const [width, height] = s.viewport.split("x").map(Number);
      if (!width || !height) throw new Error(s.viewport);
      const page = await browser.newPage({ viewport: { width, height } });
      await page.goto(scenarioUrl(target, s));
      const rows = page.locator(s.locator).locator("tbody tr");
      await rows.first().waitFor({ timeout: 5000 });
      await page.evaluate(() => document.fonts.ready);
      counts.set(
        s.id,
        await rows.evaluateAll(
          (elements) =>
            elements.filter((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.height > 0 &&
                r.width > 0 &&
                r.top >= 0 &&
                r.bottom <= innerHeight &&
                r.left >= 0 &&
                r.right <= innerWidth
              );
            }).length,
        ),
      );
      await page.close();
    }
    return counts;
  } finally {
    await browser.close();
  }
}

export function brief(
  bundle: Bundle,
  contract: Contract,
  scenarios: Scenario[],
  counts: Map<string, number>,
) {
  const base = `https://github.com/justiny/seam/blob/${bundle.inputs.build}/`;
  const lines = [
    "# Should Compact become the starting layout?",
    "",
    "**Local practice batch · No rollout decision recorded by this scan.**",
    "",
    "Operations wants more payments in view. Finance Controls wants reviewers to catch similar payers and missing references. Standard remains the default. Both teams are fictional.",
    "",
    `[Original request](${base}docs/pilot/transaction-density.md) · [Agreement rev ${contract.revision} and owners](${base}${pilot}/README.md) · [Raw observations](./${bundle.run}.json)`,
    "",
    `Build ${bundle.inputs.build}`,
    "",
    "## What fits before scrolling?",
    "",
    "| Scenario | Viewport | Full rows | Automated checks |",
    "| --- | --- | ---: | --- |",
  ];
  let complete = bundle.coverage.notChecked.length === 0;
  const automated = contract.requirements.filter((r) => r.kind !== "manual");
  for (const s of scenarios) {
    const checked = bundle.coverage.checked.includes(s.id);
    const results = bundle.observations.filter((o) => o.scenario === s.id);
    const passed = automated.filter((r) =>
      results.some((o) => o.requirement === r.id && o.outcome === "pass"),
    ).length;
    const rows = checked ? counts.get(s.id) : undefined;
    if (rows === undefined || passed !== automated.length) complete = false;
    lines.push(
      `| ${s.id} | ${s.viewport} | ${rows ?? "—"} | ${checked ? `${passed} of ${automated.length} passed` : "Not checked"} |`,
    );
  }
  lines.push(
    "",
    "A dash means the comparison was unavailable. Full rows are counted in a fresh rendering of the same batch. A higher count cannot establish faster work or fewer mistakes.",
    "",
    "## What did the scanner find?",
    "",
  );
  for (const gap of bundle.coverage.notChecked)
    lines.push(`- ${gap.scenario} was not checked. ${gap.reason}`);
  for (const o of bundle.observations) {
    if (o.check === "manual") continue;
    lines.push(
      `- **${o.outcome}** · ${o.scenario} · ${o.requirement} · expected ${o.expected} · observed ${o.observed}`,
    );
    if (o.outcome !== "pass") complete = false;
  }
  lines.push(
    "",
    "## What still needs a person?",
    "",
    "Try each layout at both widths. These manual requirements have no attestations in this local run.",
    "",
  );
  for (const r of contract.requirements) if (r.kind === "manual") lines.push(`- ${r.statement}`);
  lines.push(
    "",
    "## Where would you allow Compact?",
    "",
    "Compare keeping Standard, limiting Compact to desktop, changing both defaults and deferring. Preserve each reviewer’s own words and any disagreement. Record who chose, the downside they accepted and who bears it.",
    "",
    "Follow-up remains unassigned until someone accepts. Name the recipient and review date. Revisit after a wrong selection, lost reference or inaccessible comparison.",
    "",
  );
  return { complete, markdown: lines.join("\n") };
}

export async function collect(commit: string, practiceDir?: string) {
  const dir = mkdtempSync(join(tmpdir(), "reconciliation-scan-"));
  try {
    stage(dir);
    const contract = loadContract(join(dir, ".seam/contracts/reconciliation.json"));
    const scenarios = loadScenarios(join(dir, ".seam/scenarios.json"));
    if (!contract.ok || !scenarios.ok) throw new Error("Invalid pilot agreement or scenarios");
    const site = join(dir, "site");
    await buildPilot(site);
    writeFileSync(join(site, "seam-build.json"), JSON.stringify({ sha: commit }));
    const server = await serve(site);
    try {
      const result = await scan({
        root: dir,
        target: server.url,
        runner: "local-pilot",
        time: new Date(),
        commit,
        fetchJson: async (url) => (await fetch(url)).json(),
        render: renderScenarios,
      });
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      const { bundle, artifacts } = result;
      if (bundle.inputs.build !== commit) throw new Error("Unexpected pilot build");
      const counts = await countRows(
        server.url,
        scenarios.scenarios.filter((s) => bundle.coverage.checked.includes(s.id)),
      ).catch((error: unknown) => {
        console.error("Row comparison unavailable", error);
        return new Map<string, number>();
      });
      if (practiceDir) cpSync(site, practiceDir, { recursive: true });
      return {
        bundle,
        contract: contract.contract,
        scenarios: scenarios.scenarios,
        counts,
        artifacts,
        ...brief(bundle, contract.contract, scenarios.scenarios, counts),
      };
    } finally {
      await server.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const commit = cleanCommit(root);
  const result = await collect(commit);
  if (cleanCommit(root) !== commit) throw new Error("HEAD changed during scan");
  const out = join(root, "reconciliation-evidence");
  const written = writeBundle(out, result.bundle, result.artifacts);
  if (!written.ok) throw new Error(JSON.stringify(written.errors));
  const path = join(out, `${result.bundle.run}.md`);
  writeFileSync(path, result.markdown, { flag: "wx" });
  console.log(result.markdown, path);
  if (!result.complete) process.exitCode = 1;
}
