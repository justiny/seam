import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import type { Bundle, Observation } from "./bundle.ts";
import { type Contract, loadContract } from "./contract.ts";
import { gateBundle, gateMarkdown } from "./gate.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

function pilot(): Contract {
  const loaded = loadContract(join(repoRoot, ".seam", "contracts", "plan-card.json"));
  assert.ok(loaded.ok);
  return structuredClone(loaded.contract);
}

function observation(
  requirement: string,
  outcome: Observation["outcome"],
  scenario = "checkout-default",
): Observation {
  return {
    contract: "plan-card",
    requirement,
    scenario,
    check: "min-size",
    expected: ">= 44x44",
    observed: outcome === "pass" ? "294x44" : "294x40",
    outcome,
  };
}

function bundle(observations: Observation[], notChecked: Bundle["coverage"]["notChecked"] = []) {
  const scenarios = ["checkout-default", "checkout-long-list"];
  const skipped = new Set(notChecked.map((entry) => entry.scenario));
  const result: Bundle = {
    run: "20261213T224510123Z-hosted-4f2c1a0",
    runner: "hosted",
    scanner: "0.1.0",
    inputs: {
      target: "http://127.0.0.1:4173",
      build: "4f2c1a0000000000000000000000000000000000",
      contracts: [
        { id: "plan-card", revision: 3, commit: "4f2c1a0", tokens: "7cb1cdf156c3" },
      ] as Bundle["inputs"]["contracts"],
    },
    coverage: { checked: scenarios.filter((id) => !skipped.has(id)), notChecked },
    observations,
  };
  return result;
}

test("a scan where everything passes is clear", () => {
  const gate = gateBundle(bundle([observation("target-size", "pass")]), [pilot()]);
  assert.equal(gate.clear, true);
  assert.equal(gate.passed.length, 1);
});

test("a failing observation blocks", () => {
  const gate = gateBundle(bundle([observation("target-size", "fail")]), [pilot()]);
  assert.equal(gate.clear, false);
  assert.deepEqual(
    gate.failed.map((o) => o.requirement),
    ["target-size"],
  );
});

test("a signed exception stops a failure blocking, and only in its scenario", () => {
  const contract = pilot();
  contract.exceptions = [
    { requirement: "features-max", scenario: "checkout-long-list", reason: "Team is long." },
  ];
  const long = observation("features-max", "fail", "checkout-long-list");
  const covered = gateBundle(bundle([long]), [contract]);
  assert.equal(covered.clear, true);
  assert.deepEqual(covered.excepted, [{ observation: long, reason: "Team is long." }]);

  const elsewhere = gateBundle(bundle([observation("features-max", "fail")]), [contract]);
  assert.equal(elsewhere.clear, false);
  assert.equal(elsewhere.excepted.length, 0);
});

test("an exception with no scenario covers every scenario", () => {
  const contract = pilot();
  contract.exceptions = [{ requirement: "features-max", reason: "Agreed." }];
  const gate = gateBundle(bundle([observation("features-max", "fail")]), [contract]);
  assert.equal(gate.clear, true);
});

test("a scenario that was not checked blocks, even when nothing failed", () => {
  const gate = gateBundle(
    bundle(
      [observation("target-size", "pass")],
      [{ scenario: "checkout-long-list", reason: "locator matched nothing within 5s" }],
    ),
    [pilot()],
  );
  assert.equal(gate.clear, false);
  assert.equal(gate.failed.length, 0);
  assert.equal(gate.notChecked.length, 1);
});

test("a scan that checked nothing is not clear", () => {
  const empty = bundle([]);
  empty.coverage.checked = [];
  assert.equal(gateBundle(empty, [pilot()]).clear, false);
});

test("needing a person does not block", () => {
  const gate = gateBundle(bundle([observation("keyboard-and-screen-reader", "needs-person")]), [
    pilot(),
  ]);
  assert.equal(gate.clear, true);
  assert.equal(gate.needsPerson.length, 1);
});

test("the summary lists failed, passed and not checked, with expected and observed", () => {
  const failed: Observation = {
    ...observation("padding-rendered", "fail"),
    expected: "24px",
    observed: "20px",
    evidence: "plan-card--padding-rendered--checkout-default.png",
  };
  const scan = bundle(
    [failed, observation("target-size", "pass")],
    [{ scenario: "checkout-long-list", reason: "a | b" }],
  );
  const markdown = gateMarkdown(scan, gateBundle(scan, [pilot()]));
  assert.match(markdown, /^## Seam scan: blocked\n/);
  assert.match(markdown, /\*\*1 failed, 1 passed, 1 scenarios not checked\.\*\*/);
  assert.ok(
    markdown.includes(
      "| checkout-default | padding-rendered | 24px | 20px | `20261213T224510123Z-hosted-4f2c1a0/plan-card--padding-rendered--checkout-default.png` in the bundle artifact |",
    ),
  );
  // A pipe in a cell must not break the table.
  assert.ok(markdown.includes("| checkout-long-list | a \\| b |"));
  assert.ok(markdown.includes("<details><summary>Passed</summary>"));
});

test("a clear summary says so and has no failed section", () => {
  const scan = bundle([observation("target-size", "pass")]);
  const markdown = gateMarkdown(scan, gateBundle(scan, [pilot()]));
  assert.match(markdown, /^## Seam scan: clear\n/);
  assert.ok(!markdown.includes("### Failed"));
});
