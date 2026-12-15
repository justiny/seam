import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { validateWorkspace } from "./workspace.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const fixtures = "packages/core/src/fixtures/contracts";

/** One line per file. Rules come and go by signed pull request, so they are listed only on request. */
function summary(root: string, files: string[] = [], rules = false): string[] {
  const reports = validateWorkspace(root, files).filter(
    (report) => rules || !report.path.startsWith(join(".seam", "rules")),
  );
  return reports.flatMap((report) =>
    report.errors.length === 0
      ? [`ok ${report.path}`]
      : report.errors.map((error) => `${report.path} ${error.code} ${error.pointer}`),
  );
}

/** A throwaway copy of the repo's signed files and tokens. */
function copyOfRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "seam-workspace-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  const css = join("examples", "checkout", "src", "components", "plan-card.css");
  cpSync(join(repoRoot, css), join(root, css), { recursive: true });
  mkdirSync(join(root, "tokens"));
  cpSync(join(repoRoot, "tokens", "tokens.json"), join(root, "tokens", "tokens.json"));
  return root;
}

test("the repo's own signed files validate together", () => {
  assert.deepEqual(summary(repoRoot), [
    "ok .seam/scenarios.json",
    "ok .seam/owners.json",
    "ok .seam/contracts/plan-card.json",
  ]);
});

// Exit check: a contract naming a missing scenario fails validation.
test("a contract naming a missing scenario fails", () => {
  assert.deepEqual(summary(repoRoot, [`${fixtures}/unknown-scenario.json`]), [
    "ok .seam/scenarios.json",
    `${fixtures}/unknown-scenario.json contract/unknown-scenario /scenarios/2`,
  ]);
});

// Exit check: so does one naming a missing token.
test("a contract naming a missing token fails", () => {
  assert.deepEqual(summary(repoRoot, [`${fixtures}/unknown-token.json`]), [
    "ok .seam/scenarios.json",
    `${fixtures}/unknown-token.json contract/unknown-token /requirements/0/token`,
  ]);
});

test("removing a scenario from the list fails the contract that names it", () => {
  const root = copyOfRepo();
  const path = join(root, ".seam", "scenarios.json");
  const list: unknown = JSON.parse(readFileSync(path, "utf8"));
  assert.ok(Array.isArray(list));
  writeFileSync(path, JSON.stringify(list.slice(0, 1)));
  assert.deepEqual(summary(root), [
    "ok .seam/scenarios.json",
    "ok .seam/owners.json",
    ".seam/contracts/plan-card.json contract/unknown-scenario /scenarios/1",
  ]);
});

test("removing a token from the tokens file fails the contract that names it", () => {
  const root = copyOfRepo();
  writeFileSync(join(root, "tokens", "tokens.json"), '{"space":{"5":"20px"}}');
  assert.deepEqual(summary(root), [
    "ok .seam/scenarios.json",
    "ok .seam/owners.json",
    ".seam/contracts/plan-card.json contract/unknown-token /requirements/0/token",
    ".seam/contracts/plan-card.json contract/unknown-token /requirements/1/token",
  ]);
});

test("a missing tokens file or scenario list is one clear failure each", () => {
  const noTokens = copyOfRepo();
  rmSync(join(noTokens, "tokens"), { recursive: true });
  assert.deepEqual(summary(noTokens), [
    "ok .seam/scenarios.json",
    "ok .seam/owners.json",
    ".seam/contracts/plan-card.json contract/tokens-unusable /source/tokens",
  ]);

  const noScenarios = copyOfRepo();
  rmSync(join(noScenarios, ".seam", "scenarios.json"));
  assert.deepEqual(summary(noScenarios), [
    ".seam/scenarios.json scenarios/unreadable ",
    "ok .seam/owners.json",
    "ok .seam/contracts/plan-card.json",
  ]);
});

test("a contract that fails its own schema is not checked for references", () => {
  assert.deepEqual(summary(repoRoot, [`${fixtures}/observed-field.json`]), [
    "ok .seam/scenarios.json",
    `${fixtures}/observed-field.json contract/observed-field /requirements/1/observed`,
  ]);
});

test("a contract naming a stylesheet that does not exist fails", () => {
  assert.deepEqual(summary(repoRoot, [`${fixtures}/unknown-stylesheet.json`]), [
    "ok .seam/scenarios.json",
    `${fixtures}/unknown-stylesheet.json contract/unknown-stylesheet /source/styles/0`,
  ]);
});

// P22: rule files are validated with the other signed files.

test("a rule must name a contract here, a listed machine account and owners as signers", () => {
  const root = copyOfRepo();
  const owners = JSON.parse(readFileSync(join(root, ".seam", "owners.json"), "utf8"));
  writeFileSync(
    join(root, ".seam", "owners.json"),
    JSON.stringify({ ...owners, agents: ["seam-bot"] }),
  );
  const rule = {
    name: "token-swap",
    agent: "seam-bot",
    action: "merge",
    conditions: { contract: "plan-card", change: "literal-to-token", rendered: "unchanged" },
    signedBy: ["justiny"],
  };
  rmSync(join(root, ".seam", "rules"), { recursive: true, force: true });
  mkdirSync(join(root, ".seam", "rules"));
  const write = (name: string, value: unknown) =>
    writeFileSync(join(root, ".seam", "rules", name), JSON.stringify(value));
  const rules = () => summary(root, [], true).filter((line) => line.includes(".seam/rules/"));

  write("token-swap.json", rule);
  assert.deepEqual(rules(), ["ok .seam/rules/token-swap.json"]);

  write("token-swap.json", {
    ...rule,
    agent: "other-bot",
    conditions: { ...rule.conditions, contract: "nope" },
    signedBy: ["justiny", "mallory"],
  });
  assert.deepEqual(rules(), [
    ".seam/rules/token-swap.json rule/unknown-contract /conditions/contract",
    ".seam/rules/token-swap.json rule/unknown-agent /agent",
    ".seam/rules/token-swap.json rule/signer-not-owner /signedBy/1",
  ]);

  write("renamed.json", rule);
  assert.ok(rules().includes(".seam/rules/renamed.json rule/name-mismatch /name"));
});
