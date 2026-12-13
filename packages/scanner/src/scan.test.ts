import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { validateBundle } from "@seam/core";
import { type ScanOptions, scan, scannerVersion, targetUrl } from "./scan.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const BUILD = "4f2c1a".padEnd(40, "0");
const COMMIT = "86d8775".padEnd(40, "0");

function options(overrides: Partial<ScanOptions> = {}): ScanOptions {
  return {
    root: repoRoot,
    target: "http://127.0.0.1:4173",
    runner: "local",
    time: new Date("2026-12-13T22:45:10.123Z"),
    commit: COMMIT,
    fetchJson: async () => ({ sha: BUILD }),
    ...overrides,
  };
}

function copyOfRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "seam-scan-root-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  mkdirSync(join(root, "tokens"));
  cpSync(join(repoRoot, "tokens", "tokens.json"), join(root, "tokens", "tokens.json"));
  return root;
}

test("an empty scan lists every scenario as not checked and observes nothing", async () => {
  const result = await scan(options());
  assert.ok(result.ok);
  const { bundle } = result;
  assert.deepEqual(validateBundle(bundle), { ok: true, bundle });
  assert.equal(bundle.run, "20261213T224510123Z-local-4f2c1a0");
  assert.equal(bundle.scanner, scannerVersion);
  assert.deepEqual(bundle.inputs, {
    target: "http://127.0.0.1:4173",
    build: BUILD,
    contracts: [
      { id: "plan-card", revision: 1, commit: COMMIT, tokens: bundle.inputs.contracts[0]?.tokens },
    ],
  });
  assert.deepEqual(bundle.coverage.checked, []);
  assert.deepEqual(
    bundle.coverage.notChecked.map((entry) => entry.scenario),
    ["checkout-default", "checkout-long-list"],
  );
  assert.ok(bundle.coverage.notChecked.every((entry) => entry.reason === "no checks implemented"));
  assert.deepEqual(bundle.observations, []);
});

test("the build file is read from the target, with or without a trailing slash", async () => {
  const asked: string[] = [];
  const fetchJson = async (url: string) => {
    asked.push(url);
    return { sha: BUILD };
  };
  await scan(options({ target: "http://example.test", fetchJson }));
  await scan(options({ target: "http://example.test/", fetchJson }));
  assert.deepEqual(asked, [
    "http://example.test/seam-build.json",
    "http://example.test/seam-build.json",
  ]);
  assert.equal(targetUrl("http://example.test//", "/checkout"), "http://example.test/checkout");
});

test("a scan fails without a bundle when the build is unknown", async () => {
  const code = async (fetchJson: ScanOptions["fetchJson"]) => {
    const result = await scan(options({ fetchJson }));
    return result.ok ? "ok" : result.errors.map((error) => error.code).join();
  };
  assert.equal(await code(async () => ({})), "scan/build-invalid");
  assert.equal(await code(async () => ({ sha: "main" })), "scan/build-invalid");
  assert.equal(await code(async () => null), "scan/build-invalid");
  assert.equal(
    await code(async () => {
      throw new Error("connection refused");
    }),
    "scan/build-unreadable",
  );
});

test("a scan refuses signed files that do not validate, before asking the target", async () => {
  const root = copyOfRepo();
  writeFileSync(join(root, ".seam", "scenarios.json"), "[]");
  let asked = false;
  const result = await scan(
    options({
      root,
      fetchJson: async () => {
        asked = true;
        return { sha: BUILD };
      },
    }),
  );
  assert.ok(!result.ok);
  assert.deepEqual(
    result.errors.map((error) => error.code),
    ["contract/unknown-scenario", "contract/unknown-scenario"],
  );
  assert.equal(asked, false);
});

test("a scenario no contract names is left out of coverage", async () => {
  const root = copyOfRepo();
  const extra = {
    id: "checkout-compact",
    route: "/checkout",
    locator: "[data-seam='plan-card']",
    state: "default",
    fixture: "plans",
    viewport: "320x568",
    theme: "light",
  };
  const path = join(root, ".seam", "scenarios.json");
  const list: unknown = JSON.parse(readFileSync(path, "utf8"));
  assert.ok(Array.isArray(list));
  writeFileSync(path, JSON.stringify([...list, extra]));
  const result = await scan(options({ root }));
  assert.ok(result.ok);
  assert.deepEqual(
    result.bundle.coverage.notChecked.map((entry) => entry.scenario),
    ["checkout-default", "checkout-long-list"],
  );
});
