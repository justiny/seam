import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  evaluate,
  loadContract,
  loadOwners,
  loadRule,
  loadScenarios,
  loadTokens,
  rulePaths,
  ruleUnmet,
  type SignaturesInput,
} from "@seam/core";
import { checkManual, renderScenarios } from "@seam/scanner";
import { buildPilot } from "./build.ts";
import { serve } from "./serve.ts";

const root = resolve(import.meta.dirname, "../..");
const pilot = ".seam/pilots/reconciliation";
const loaded = loadContract(join(root, pilot, "contract.json"));
assert.ok(loaded.ok, JSON.stringify(loaded));
const { contract } = loaded;
const owners = loadOwners(join(root, ".seam/owners.json"));
assert.ok(owners.ok && owners.owners);
const baseOwners = owners.owners;

test("the pilot agreement covers both densities at each viewport and leaves judgment to people", async (t) => {
  const scenarios = loadScenarios(join(root, pilot, "scenarios.json"));
  assert.ok(scenarios.ok);
  assert.deepEqual(
    scenarios.scenarios.map((s) => s.id),
    contract.scenarios,
  );
  assert.deepEqual(
    scenarios.scenarios.map((s) => [s.viewport, s.fixture]),
    [
      ["1360x960", "payments-standard"],
      ["1360x960", "payments-compact"],
      ["320x844", "payments-standard"],
      ["320x844", "payments-compact"],
    ],
  );
  for (const path of [contract.source.code, ...(contract.source.styles ?? [])])
    assert.ok(existsSync(join(root, path)), path);
  const tokens = loadTokens(join(root, contract.source.tokens));
  assert.ok(tokens.ok);
  const contracts = [{ contract, tokens: tokens.tokens }];
  const out = mkdtempSync(join(tmpdir(), "seam-agreement-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  await buildPilot(out);
  const server = await serve(out);
  t.after(server.close);
  const result = await renderScenarios({
    target: server.url,
    contracts,
    scenarios: scenarios.scenarios,
  });
  assert.deepEqual(result.notChecked, []);
  assert.deepEqual(result.checked, contract.scenarios);
  for (const id of contract.scenarios) {
    const observations = result.observations.filter((o) => o.scenario === id);
    assert.deepEqual(
      observations.map((o) => o.requirement),
      ["comparison-target", "wrapped-target", "transfer-identity", "initial-accessibility"],
    );
    for (const o of observations) assert.equal(o.outcome, "pass", JSON.stringify(o));
  }
  // No attestation in an empty evidence directory, even with a clean browser run.
  const manual = checkManual(out, contracts);
  assert.equal(manual.length, 5);
  assert.ok(manual.every((r) => r.outcome === "needs-person"));
});

test("pilot terms use the base owners and cannot be signed by an agent or stale approval", () => {
  assert.deepEqual(contract.owners, baseOwners.owners);
  const input: SignaturesInput = {
    baseOwners,
    baseContracts: [],
    changedFiles: [`${pilot}/contract.json`, `${pilot}/scenarios.json`],
    author: { login: "seam-bot", bot: false },
    reviews: [],
    headSha: "current",
  };
  const owner = { login: "justiny", bot: false, state: "APPROVED", commitId: "current" };
  const unsigned = evaluate(input);
  assert.equal(unsigned.gate, "signed-files");
  assert.deepEqual(unsigned.missingGroups, ["appearance", "behavior", "accessibility"]);
  for (const review of [
    { ...owner, login: "seam-bot" },
    { ...owner, bot: true },
    { ...owner, commitId: "old" },
    { ...owner, state: "CHANGES_REQUESTED" },
  ]) {
    assert.equal(evaluate({ ...input, reviews: [review] }).satisfied, false);
  }
  assert.equal(evaluate({ ...input, reviews: [owner] }).satisfied, true);
});

test("no current delegation covers reconciliation code or styles", () => {
  for (const path of rulePaths(root)) {
    const loaded = loadRule(path);
    assert.ok(loaded.ok);
    const { rule } = loaded;
    assert.notEqual(rule.conditions.contract, contract.id);
    const base = loadContract(join(root, ".seam/contracts", `${rule.conditions.contract}.json`));
    assert.ok(base.ok);
    for (const file of [contract.source.code, ...(contract.source.styles ?? [])]) {
      const changedFiles = [file];
      const unmet = ruleUnmet(rule, {
        contract: base.contract,
        changedFiles,
        files: [],
        headSha: "current",
        baseScan: undefined,
        headScan: undefined,
      });
      assert.ok(unmet.some((reason) => reason.includes(file)));
      const input: SignaturesInput = {
        baseOwners,
        baseContracts: [],
        changedFiles,
        author: { login: rule.agent, bot: false },
        reviews: [],
        headSha: "current",
        ruleChecks: [{ ...rule, unmet }],
      };
      const decision = evaluate(input);
      assert.equal(decision.gate, "machine-code");
      assert.equal(decision.satisfied, false);
    }
  }
});
