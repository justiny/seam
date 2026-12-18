import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { validateBundle } from "@seam/core";
import type { Render } from "./rendered.ts";
import { type ScanOptions, scan, scannerVersion, targetUrl } from "./scan.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

/** The signed contract's revision, read so that a contract change does not break these tests. */
const REVISION: number = JSON.parse(
  readFileSync(join(repoRoot, ".seam", "contracts", "plan-card.json"), "utf8"),
).revision;
const BUILD = "4f2c1a".padEnd(40, "0");
const COMMIT = "86d8775".padEnd(40, "0");

/** Stands in for the browser: nothing runs, so every scenario is not checked. */
const nothingRan: Render = async ({ scenarios }) => ({
  checked: [],
  notChecked: scenarios.map((scenario) => ({ scenario: scenario.id, reason: "did not run" })),
  observations: [],
  artifacts: [],
});

function options(overrides: Partial<ScanOptions> = {}): ScanOptions {
  return {
    root: repoRoot,
    target: "http://127.0.0.1:4173",
    runner: "local",
    time: new Date("2026-12-13T22:45:10.123Z"),
    commit: COMMIT,
    fetchJson: async () => ({ sha: BUILD }),
    render: nothingRan,
    ...overrides,
  };
}

function copyOfRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "seam-scan-root-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  const css = join("examples", "checkout", "src", "components", "plan-card.css");
  cpSync(join(repoRoot, css), join(root, css), { recursive: true });
  mkdirSync(join(root, "tokens"));
  cpSync(join(repoRoot, "tokens", "tokens.json"), join(root, "tokens", "tokens.json"));
  return root;
}

test("a scan where nothing ran lists every scenario as not checked and observes nothing", async () => {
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
      {
        id: "plan-card",
        revision: REVISION,
        commit: COMMIT,
        tokens: bundle.inputs.contracts[0]?.tokens,
      },
    ],
  });
  assert.deepEqual(bundle.coverage.checked, []);
  assert.deepEqual(
    bundle.coverage.notChecked.map((entry) => entry.scenario),
    ["checkout-default", "checkout-long-list"],
  );
  assert.ok(bundle.coverage.notChecked.every((entry) => entry.reason === "did not run"));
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

test("a stated build is used without asking the target, and has to be a full SHA", async () => {
  const fetchJson = async () => {
    throw new Error("a Storybook has no build file");
  };
  const stated = await scan(options({ fetchJson, build: "c".repeat(40) }));
  assert.equal(stated.ok && stated.bundle.inputs.build, "c".repeat(40));
  const short = await scan(options({ fetchJson, build: "a2cee90" }));
  assert.deepEqual(short.ok ? [] : short.errors.map((error) => error.code), ["scan/build-invalid"]);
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

test("what the rendered checks report becomes the bundle's coverage and observations", async () => {
  const seen: string[][] = [];
  const render: Render = async ({ target, scenarios, contracts }) => {
    seen.push([target, ...scenarios.map((s) => s.id), ...contracts.map((c) => c.contract.id)]);
    return {
      checked: ["checkout-default"],
      notChecked: [{ scenario: "checkout-long-list", reason: "fixture missing" }],
      observations: [
        {
          contract: "plan-card",
          requirement: "padding-rendered",
          scenario: "checkout-default",
          check: "style-equals-token",
          expected: "24px",
          observed: "20px",
          outcome: "fail",
          evidence: "shot.png",
        },
      ],
      artifacts: [{ name: "shot.png", data: Buffer.from("png") }],
    };
  };
  const result = await scan(options({ render }));
  assert.ok(result.ok);
  assert.deepEqual(seen, [
    ["http://127.0.0.1:4173", "checkout-default", "checkout-long-list", "plan-card"],
  ]);
  assert.deepEqual(result.bundle.coverage, {
    checked: ["checkout-default"],
    notChecked: [{ scenario: "checkout-long-list", reason: "fixture missing" }],
  });
  // The binding and manual checks add their own observations, in contract order, but only
  // for the scenario that was checked.
  assert.deepEqual(
    result.bundle.observations.map((o) => [o.requirement, o.scenario, o.check, o.outcome]),
    [
      ["padding-binding", "checkout-default", "token-binding", "pass"],
      ["padding-rendered", "checkout-default", "style-equals-token", "fail"],
      ["keyboard-and-screen-reader", "checkout-default", "manual", "needs-person"],
    ],
  );
  assert.deepEqual(
    result.artifacts.map((artifact) => artifact.name),
    ["shot.png"],
  );
  assert.deepEqual(validateBundle(result.bundle), { ok: true, bundle: result.bundle });
});

test("a crash in the rendered checks fails the scan instead of passing quietly", async () => {
  const result = await scan(
    options({
      render: async () => {
        throw new Error("browser did not start");
      },
    }),
  );
  assert.ok(!result.ok);
  assert.deepEqual(
    result.errors.map((error) => error.code),
    ["scan/render-failed"],
  );
});

// P11: a deployed build is judged by its own contract. A newer one on main is a rollout.

test("a scan with no newer contract on the default branch records no rollout", async () => {
  const same = await scan(options({ latest: [{ id: "plan-card", revision: 1 }] }));
  assert.ok(same.ok);
  assert.equal("rollout" in same.bundle, false);
  const local = await scan(options());
  assert.ok(local.ok);
  assert.equal("rollout" in local.bundle, false);
});

test("a newer contract on the default branch marks the bundle rollout: pending", async () => {
  const newer = await scan(options({ latest: [{ id: "plan-card", revision: 99 }] }));
  assert.ok(newer.ok);
  assert.equal(newer.bundle.rollout, "pending");
  assert.deepEqual(validateBundle(newer.bundle), { ok: true, bundle: newer.bundle });
  // The build is still judged by the contract it was built with.
  assert.ok((newer.bundle.inputs.contracts[0]?.revision ?? 99) < 99);
});

test("a contract the deployed build does not have yet is also a rollout", async () => {
  const added = await scan(options({ latest: [{ id: "new-card", revision: 1 }] }));
  assert.ok(added.ok);
  assert.equal(added.bundle.rollout, "pending");
});

test("a bundle's rollout can only be pending", async () => {
  const result = await scan(options());
  assert.ok(result.ok);
  const odd = validateBundle({ ...result.bundle, rollout: "done" });
  assert.equal(odd.ok, false);
});
