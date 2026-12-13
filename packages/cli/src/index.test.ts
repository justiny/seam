import assert from "node:assert/strict";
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
