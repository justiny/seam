import assert from "node:assert/strict";
import { mkdtempSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadBundle } from "@seam/core";
import manifest from "../package.json" with { type: "json" };
import { run } from "./index.ts";

test("--version prints the package version", async () => {
  assert.deepEqual(await run(["--version"]), {
    exitCode: 0,
    stdout: `${manifest.version}\n`,
    stderr: "",
  });
});

test("no arguments prints usage", async () => {
  const result = await run([]);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /^Usage: seam/);
});

test("an unknown command exits 2 and names it", async () => {
  const result = await run(["nope"]);
  assert.equal(result.exitCode, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /unknown command "nope"/);
});

const repoRoot = join(import.meta.dirname, "..", "..", "..");

test("validate accepts the scenario list and the pilot contract", async () => {
  const result = await run(["validate"], repoRoot);
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.stdout.split("\n"), [
    "ok    .seam/scenarios.json  2 scenarios",
    "ok    .seam/contracts/plan-card.json  plan-card revision 2, 6 requirements",
    "2 valid, 0 invalid",
    "",
  ]);
});

test("validate prints the code and pointer for a broken contract and exits 1", async () => {
  const file = "packages/core/src/fixtures/contracts/observed-field.json";
  const result = await run(["validate", file], repoRoot);
  assert.equal(result.exitCode, 1);
  assert.match(result.stdout, /contract\/observed-field {2}\/requirements\/1\/observed/);
});

test("validate fails when there is nothing to validate", async () => {
  const result = await run(["validate"], import.meta.dirname);
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /no contracts/);
});

const fixtures = "packages/core/src/fixtures/contracts";

// Exit check: a contract naming a missing scenario fails validation. So does one naming a missing token.
test("validate fails a contract that names a missing scenario", async () => {
  const result = await run(["validate", `${fixtures}/unknown-scenario.json`], repoRoot);
  assert.equal(result.exitCode, 1);
  assert.match(
    result.stdout,
    /contract\/unknown-scenario {2}\/scenarios\/2 {2}scenario "checkout-compact"/,
  );
  assert.match(result.stdout, /1 valid, 1 invalid\n$/);
});

test("validate fails a contract that names a missing token", async () => {
  const result = await run(["validate", `${fixtures}/unknown-token.json`], repoRoot);
  assert.equal(result.exitCode, 1);
  assert.match(
    result.stdout,
    /contract\/unknown-token {2}\/requirements\/0\/token {2}token "space.7"/,
  );
});

// Exit check: seam tokens resolve space.6 prints 24px and a revision.
test("tokens resolve prints the value and the tokens revision", async () => {
  const result = await run(["tokens", "resolve", "space.6"], repoRoot);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /^24px {2}revision [0-9a-f]{12} {2}tokens\/tokens\.json\n$/);
});

test("tokens resolve takes an explicit file and agrees with the default", async () => {
  const explicit = await run(
    ["tokens", "resolve", "space.6", "--file", "tokens/tokens.json"],
    repoRoot,
  );
  assert.deepEqual(explicit, await run(["tokens", "resolve", "space.6"], repoRoot));
});

test("tokens resolve fails on a missing token, a group, and bad usage", async () => {
  assert.equal((await run(["tokens", "resolve", "space.7"], repoRoot)).exitCode, 1);
  assert.match(
    (await run(["tokens", "resolve", "space"], repoRoot)).stderr,
    /token "space" is not in/,
  );
  assert.equal((await run(["tokens", "resolve"], repoRoot)).exitCode, 2);
  assert.equal((await run(["tokens", "resolve", "space.6", "--file"], repoRoot)).exitCode, 2);
  assert.match(
    (await run(["tokens", "resolve", "space.6"], import.meta.dirname)).stderr,
    /pass --file/,
  );
});

// P4: seam scan. These start a tiny server that plays the target.

const BUILD = "4f2c1a".padEnd(40, "0");

async function withTarget<T>(
  body: string,
  use: (target: string) => Promise<T>,
  status = 200,
): Promise<T> {
  const server = createServer((request, response) => {
    const found = request.url === "/seam-build.json";
    response.writeHead(found ? status : 404, { "content-type": "application/json" });
    response.end(found ? body : "{}");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(typeof address === "object" && address !== null);
  try {
    return await use(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
  }
}

const outDir = () => mkdtempSync(join(tmpdir(), "seam-scan-"));

// Exit check: the output validates against the schema.
test("scan writes a valid bundle, with scenarios it cannot open reported as not checked", async () => {
  const out = outDir();
  const result = await withTarget(JSON.stringify({ sha: BUILD }), (target) =>
    run(["scan", "--target", target, "--out", out, "--runner", "ci"], repoRoot),
  );
  assert.equal(result.stderr, "");
  assert.equal(result.exitCode, 0);

  const files = readdirSync(out);
  assert.equal(files.length, 1);
  const loaded = loadBundle(join(out, files[0] ?? ""));
  assert.deepEqual(loaded.ok ? [] : loaded.errors, []);
  assert.ok(loaded.ok);
  const { bundle } = loaded;
  assert.equal(`${bundle.run}.json`, files[0]);
  assert.match(bundle.run, /^\d{8}T\d{9}Z-ci-4f2c1a0$/);
  assert.equal(bundle.inputs.build, BUILD);
  assert.deepEqual(
    bundle.inputs.contracts.map((c) => [c.id, c.revision]),
    [["plan-card", 2]],
  );
  assert.match(bundle.inputs.contracts[0]?.commit ?? "", /^[0-9a-f]{40}$/);
  assert.match(bundle.inputs.contracts[0]?.tokens ?? "", /^[0-9a-f]{12}$/);
  // This target serves only the build file, so neither scenario can load.
  assert.deepEqual(bundle.coverage.checked, []);
  assert.deepEqual(
    bundle.coverage.notChecked.map((entry) => entry.scenario),
    ["checkout-default", "checkout-long-list"],
  );
  for (const entry of bundle.coverage.notChecked) {
    assert.match(
      entry.reason,
      /^cannot load http:\/\/127\.0\.0\.1:\d+\/checkout\?fixture=plans.*HTTP 404$/,
    );
  }
  assert.match(result.stdout, /scenarios checked 0, not checked 2/);
  assert.deepEqual(bundle.observations, []);
});

// Exit check: two runs write two files.
test("two scans write two files", async () => {
  const out = outDir();
  await withTarget(JSON.stringify({ sha: BUILD }), async (target) => {
    assert.equal((await run(["scan", "--target", target, "--out", out], repoRoot)).exitCode, 0);
    await new Promise((done) => setTimeout(done, 5));
    assert.equal((await run(["scan", "--target", target, "--out", out], repoRoot)).exitCode, 0);
  });
  const files = readdirSync(out);
  assert.equal(files.length, 2);
  assert.notEqual(files[0], files[1]);
});

test("scan writes nothing when the target cannot say which build it is", async () => {
  for (const [body, status, code] of [
    ["{}", 200, "scan/build-invalid"],
    [JSON.stringify({ sha: "4f2c1a" }), 200, "scan/build-invalid"],
    ["not json", 200, "scan/build-unreadable"],
    ["{}", 500, "scan/build-unreadable"],
  ] as const) {
    const out = outDir();
    const result = await withTarget(
      body,
      (target) => run(["scan", "--target", target, "--out", out], repoRoot),
      status,
    );
    assert.equal(result.exitCode, 1, code);
    assert.match(result.stderr, new RegExp(code));
    assert.deepEqual(readdirSync(out), []);
  }
});

test("scan refuses bad arguments before doing anything", async () => {
  assert.equal((await run(["scan"], repoRoot)).exitCode, 2);
  assert.equal((await run(["scan", "--target", "http://127.0.0.1:1"], repoRoot)).exitCode, 2);
  assert.equal((await run(["scan", "--target", "x", "--out", "y"], repoRoot)).exitCode, 2);
  assert.equal((await run(["scan", "--nope"], repoRoot)).exitCode, 2);
  const runner = await run(
    ["scan", "--target", "http://127.0.0.1:1", "--out", "y", "--runner", "My CI"],
    repoRoot,
  );
  assert.equal(runner.exitCode, 2);
});
