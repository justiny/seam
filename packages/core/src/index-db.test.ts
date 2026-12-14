import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Bundle, Observation } from "./bundle.ts";
import { summariseFindings } from "./findings.ts";
import { readIndex, rebuildIndex } from "./index-db.ts";

const sha = (seed: string) => seed.padEnd(40, "0");

function observation(requirement: string, outcome: Observation["outcome"]): Observation {
  return {
    contract: "plan-card",
    requirement,
    scenario: "checkout-default",
    check: "style-equals-token",
    expected: "24px",
    observed: outcome === "pass" ? "24px" : "20px",
    outcome,
    ...(outcome === "fail" ? { evidence: "shot.png" } : {}),
  };
}

function bundle(n: number, observations: Observation[]): Bundle {
  const build = sha(`${n}aaaaaa`);
  return {
    run: `20261213T220${n}00000Z-local-${build.slice(0, 7)}`,
    runner: "local",
    scanner: "0.1.0",
    inputs: {
      target: "http://127.0.0.1:4173",
      build,
      contracts: [{ id: "plan-card", revision: 2, commit: build, tokens: "7cb1cdf156c3" }],
    },
    coverage: {
      checked: ["checkout-default"],
      notChecked: [{ scenario: "checkout-long-list", reason: "fixture missing" }],
    },
    observations,
  };
}

const bundles = [
  bundle(1, [observation("padding", "fail"), observation("size", "fail")]),
  bundle(2, [observation("padding", "fail"), observation("size", "pass")]),
];

/** Writes bundles the way the bundles branch lays them out: nested by date. */
function store(list: Bundle[] = bundles): { dir: string; db: string } {
  const root = mkdtempSync(join(tmpdir(), "seam-index-"));
  const dir = join(root, "seam-bundles");
  const day = join(dir, "bundles", "2026", "12", "13");
  mkdirSync(day, { recursive: true });
  for (const b of list) writeFileSync(join(day, `${b.run}.json`), JSON.stringify(b));
  return { dir, db: join(root, "seam.db") };
}

test("a rebuild indexes every bundle, at any depth", () => {
  const { dir, db } = store();
  assert.deepEqual(rebuildIndex(db, dir), { ok: true, bundles: 2, observations: 4, findings: 2 });
});

test("the index gives back the same records the bundles give directly", () => {
  const { dir, db } = store();
  rebuildIndex(db, dir);
  const read = readIndex(db);
  assert.ok(read.ok);
  assert.deepEqual(read.index.records, summariseFindings(bundles));
  assert.equal(read.index.bundles, 2);
  assert.deepEqual(read.index.latestScan, {
    run: bundles[1]?.run,
    build: bundles[1]?.inputs.build,
    checked: ["checkout-default"],
    notChecked: [{ scenario: "checkout-long-list", reason: "fixture missing" }],
  });
});

test("deleting the index and rebuilding gives the same records", () => {
  const { dir, db } = store();
  rebuildIndex(db, dir);
  const before = JSON.stringify(readIndex(db));
  rmSync(db);
  assert.deepEqual(readIndex(db).ok, false);
  rebuildIndex(db, dir);
  assert.equal(JSON.stringify(readIndex(db)), before);
});

test("a rebuild replaces the old index instead of adding to it", () => {
  const { dir, db } = store();
  rebuildIndex(db, dir);
  assert.deepEqual(rebuildIndex(db, dir), { ok: true, bundles: 2, observations: 4, findings: 2 });
});

test("an empty bundle directory gives an empty index", () => {
  const { dir, db } = store([]);
  assert.deepEqual(rebuildIndex(db, dir), { ok: true, bundles: 0, observations: 0, findings: 0 });
  const read = readIndex(db);
  assert.ok(read.ok);
  assert.deepEqual(read.index, { bundles: 0, latestScan: undefined, records: [] });
});

test("files that are not bundles are ignored, such as screenshots and notes", () => {
  const { dir, db } = store();
  writeFileSync(join(dir, "README.json"), "{}");
  mkdirSync(join(dir, bundles[0]?.run ?? ""), { recursive: true });
  writeFileSync(join(dir, bundles[0]?.run ?? "", "shot.png"), "png");
  assert.deepEqual(rebuildIndex(db, dir), { ok: true, bundles: 2, observations: 4, findings: 2 });
});

test("a bundle that does not validate stops the rebuild and leaves the old index", () => {
  const { dir, db } = store();
  rebuildIndex(db, dir);
  const before = readFileSync(db);
  const bad = { ...bundle(3, []), runner: "Not A Slug" };
  writeFileSync(join(dir, `${bad.run}.json`), JSON.stringify(bad));
  const result = rebuildIndex(db, dir);
  assert.ok(!result.ok);
  assert.deepEqual(
    result.errors.map((error) => `${error.code} ${error.pointer}`),
    ["schema/pattern /runner"],
  );
  assert.match(result.errors[0]?.message ?? "", /20261213T220300000Z/);
  assert.ok(readFileSync(db).equals(before));
});

test("the same run in two files stops the rebuild", () => {
  const { dir, db } = store();
  writeFileSync(join(dir, `${bundles[0]?.run}.json`), JSON.stringify(bundles[0]));
  const result = rebuildIndex(db, dir);
  assert.ok(!result.ok);
  assert.deepEqual(
    result.errors.map((error) => error.code),
    ["index/duplicate-run"],
  );
});

test("a missing bundle directory, a missing index and a file that is not an index are reported", () => {
  const { dir, db } = store();
  const none = rebuildIndex(db, join(dir, "nope"));
  assert.deepEqual(none.ok ? [] : none.errors.map((error) => error.code), ["index/no-bundles"]);
  const missing = readIndex(db);
  assert.deepEqual(missing.ok ? [] : missing.errors.map((error) => error.code), ["index/missing"]);
  writeFileSync(db, "this is not a database");
  const junk = readIndex(db);
  assert.deepEqual(junk.ok ? [] : junk.errors.map((error) => error.code), ["index/unreadable"]);
});
