import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import manifest from "../package.json" with { type: "json" };
import { run } from "./index.ts";

test("--version prints the package version", () => {
  assert.deepEqual(run(["--version"]), {
    exitCode: 0,
    stdout: `${manifest.version}\n`,
    stderr: "",
  });
});

test("no arguments prints usage", () => {
  const result = run([]);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /^Usage: seam/);
});

test("an unknown command exits 2 and names it", () => {
  const result = run(["nope"]);
  assert.equal(result.exitCode, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /unknown command "nope"/);
});

const repoRoot = join(import.meta.dirname, "..", "..", "..");

test("validate accepts the scenario list and the pilot contract", () => {
  const result = run(["validate"], repoRoot);
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.stdout.split("\n"), [
    "ok    .seam/scenarios.json  2 scenarios",
    "ok    .seam/contracts/plan-card.json  plan-card revision 1, 6 requirements",
    "2 valid, 0 invalid",
    "",
  ]);
});

test("validate prints the code and pointer for a broken contract and exits 1", () => {
  const file = "packages/core/src/fixtures/contracts/observed-field.json";
  const result = run(["validate", file], repoRoot);
  assert.equal(result.exitCode, 1);
  assert.match(result.stdout, /contract\/observed-field {2}\/requirements\/1\/observed/);
});

test("validate fails when there is nothing to validate", () => {
  const result = run(["validate"], import.meta.dirname);
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /no contracts/);
});

const fixtures = "packages/core/src/fixtures/contracts";

// Exit check: a contract naming a missing scenario fails validation. So does one naming a missing token.
test("validate fails a contract that names a missing scenario", () => {
  const result = run(["validate", `${fixtures}/unknown-scenario.json`], repoRoot);
  assert.equal(result.exitCode, 1);
  assert.match(
    result.stdout,
    /contract\/unknown-scenario {2}\/scenarios\/2 {2}scenario "checkout-compact"/,
  );
  assert.match(result.stdout, /1 valid, 1 invalid\n$/);
});

test("validate fails a contract that names a missing token", () => {
  const result = run(["validate", `${fixtures}/unknown-token.json`], repoRoot);
  assert.equal(result.exitCode, 1);
  assert.match(
    result.stdout,
    /contract\/unknown-token {2}\/requirements\/0\/token {2}token "space.7"/,
  );
});

// Exit check: seam tokens resolve space.6 prints 24px and a revision.
test("tokens resolve prints the value and the tokens revision", () => {
  const result = run(["tokens", "resolve", "space.6"], repoRoot);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /^24px {2}revision [0-9a-f]{12} {2}tokens\/tokens\.json\n$/);
});

test("tokens resolve takes an explicit file and agrees with the default", () => {
  const explicit = run(["tokens", "resolve", "space.6", "--file", "tokens/tokens.json"], repoRoot);
  assert.deepEqual(explicit, run(["tokens", "resolve", "space.6"], repoRoot));
});

test("tokens resolve fails on a missing token, a group, and bad usage", () => {
  assert.equal(run(["tokens", "resolve", "space.7"], repoRoot).exitCode, 1);
  assert.match(run(["tokens", "resolve", "space"], repoRoot).stderr, /token "space" is not in/);
  assert.equal(run(["tokens", "resolve"], repoRoot).exitCode, 2);
  assert.equal(run(["tokens", "resolve", "space.6", "--file"], repoRoot).exitCode, 2);
  assert.match(run(["tokens", "resolve", "space.6"], import.meta.dirname).stderr, /pass --file/);
});
