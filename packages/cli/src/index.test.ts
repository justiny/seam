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

test("validate accepts the pilot contract", () => {
  const result = run(["validate"], repoRoot);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /^ok {4}\.seam\/contracts\/plan-card\.json {2}plan-card revision 1/);
  assert.match(result.stdout, /1 valid, 0 invalid\n$/);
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
