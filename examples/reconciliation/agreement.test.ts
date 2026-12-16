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
  rulePaths,
  ruleUnmet,
  type SignaturesInput,
  validateBundle,
} from "@seam/core";
import { writeBundle } from "@seam/scanner";
import { brief, collect } from "./evidence.ts";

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
  const commit = "a".repeat(40);
  const { bundle, artifacts, counts, markdown, complete } = await collect(commit);
  assert.ok(validateBundle(bundle).ok);
  assert.equal(bundle.inputs.build, commit);
  assert.deepEqual(
    bundle.inputs.contracts.map((c) => [c.id, c.revision, c.commit]),
    [[contract.id, contract.revision, commit]],
  );
  assert.equal(bundle.coverage.notChecked.length, 0);
  assert.deepEqual(bundle.coverage.checked, contract.scenarios);
  assert.equal(complete, true);
  assert.ok(markdown.includes(bundle.run));
  assert.ok(markdown.includes("No rollout decision"));
  for (const size of ["desktop", "phone"]) {
    const standard = counts.get(`standard-${size}`);
    const compact = counts.get(`compact-${size}`);
    assert.ok(standard && compact && compact > standard);
  }
  const out = mkdtempSync(join(tmpdir(), "seam-evidence-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  assert.ok(writeBundle(out, bundle, artifacts).ok);
  assert.equal(writeBundle(out, bundle, artifacts).ok, false);
  for (const id of contract.scenarios) {
    const observations = bundle.observations.filter(
      (o) => o.scenario === id && o.check !== "manual",
    );
    const manual = bundle.observations.filter((o) => o.scenario === id && o.check === "manual");
    assert.equal(manual.length, 5);
    assert.ok(manual.every((o) => o.outcome === "needs-person"));
    assert.deepEqual(
      observations.map((o) => o.requirement),
      ["comparison-target", "wrapped-target", "transfer-identity", "initial-accessibility"],
    );
    for (const o of observations) assert.equal(o.outcome, "pass", JSON.stringify(o));
  }

  const report = () => brief(bundle, contract, scenarios.scenarios, counts);
  const first = bundle.observations[0];
  assert.ok(first);
  first.outcome = "fail";
  assert.equal(report().complete, false);
  assert.match(report().markdown, /\*\*fail\*\*/);
  first.outcome = "pass";
  counts.delete("standard-phone");
  assert.equal(report().complete, false);
  counts.set("standard-phone", 3);
  bundle.coverage.checked = bundle.coverage.checked.filter((id) => id !== "compact-phone");
  bundle.coverage.notChecked.push({ scenario: "compact-phone", reason: "fixture unavailable" });
  bundle.observations = bundle.observations.filter((o) => o.scenario !== "compact-phone");
  assert.equal(report().complete, false);
  assert.ok(report().markdown.includes("compact-phone | 320x844 | — | Not checked"));
  assert.ok(report().markdown.includes("fixture unavailable"));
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
