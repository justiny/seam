import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type Bundle, loadBundle, runId, validateBundle } from "@seam/core";
import { writeBundle } from "./bundle.ts";

const BUILD = "4f2c1a".padEnd(40, "0");
const time = new Date("2026-12-13T22:45:10.123Z");

function bundle(overrides: Partial<Bundle> = {}): Bundle {
  return {
    run: runId(time, "local", BUILD),
    runner: "local",
    scanner: "0.1.0",
    inputs: {
      target: "http://127.0.0.1:4173",
      build: BUILD,
      contracts: [{ id: "plan-card", revision: 1, commit: BUILD, tokens: "7cb1cdf156c3" }],
    },
    coverage: {
      checked: ["checkout-default"],
      notChecked: [{ scenario: "checkout-long-list", reason: "fixture missing" }],
    },
    observations: [
      {
        contract: "plan-card",
        requirement: "padding-rendered",
        scenario: "checkout-default",
        check: "style-equals-token",
        expected: "24px",
        observed: "20px",
        outcome: "fail",
        evidence: "artifacts/checkout-default.png",
      },
    ],
    ...overrides,
  };
}

const tempDir = () => mkdtempSync(join(tmpdir(), "seam-bundle-"));
const codes = (value: unknown) => {
  const result = validateBundle(value);
  return result.ok ? [] : result.errors.map((error) => `${error.code} ${error.pointer}`);
};

test("a run id is UTC time, runner and short build sha, and is a safe file name", () => {
  assert.equal(runId(time, "local", BUILD), "20261213T224510123Z-local-4f2c1a0");
  assert.match(runId(time, "self-hosted", BUILD), /^[A-Za-z0-9-]+$/);
});

test("a written bundle reads back identical and valid", () => {
  const dir = tempDir();
  const written = writeBundle(dir, bundle());
  assert.ok(written.ok);
  assert.equal(written.path, join(dir, "20261213T224510123Z-local-4f2c1a0.json"));
  const loaded = loadBundle(written.path);
  assert.ok(loaded.ok);
  assert.deepEqual(loaded.bundle, bundle());
});

test("the writer creates the output directory", () => {
  const dir = join(tempDir(), "bundles", "2026", "12", "13");
  assert.ok(writeBundle(dir, bundle()).ok);
  assert.equal(readdirSync(dir).length, 1);
});

// Exit check: a second write to the same path fails.
test("a second write to the same path fails and leaves the first file untouched", () => {
  const dir = tempDir();
  const first = writeBundle(dir, bundle());
  assert.ok(first.ok);
  const before = readFileSync(first.path, "utf8");

  const second = writeBundle(dir, bundle({ runner: "hosted" }));
  assert.ok(!second.ok);
  assert.deepEqual(
    second.errors.map((error) => error.code),
    ["bundle/exists"],
  );
  assert.equal(readFileSync(first.path, "utf8"), before);
  assert.equal(readdirSync(dir).length, 1);
});

test("the writer refuses a bundle that does not match the schema", () => {
  const dir = tempDir();
  const result = writeBundle(dir, bundle({ run: "today" }));
  assert.ok(!result.ok);
  assert.deepEqual(
    result.errors.map((error) => `${error.code} ${error.pointer}`),
    ["schema/pattern /run"],
  );
  assert.deepEqual(readdirSync(dir), []);
});

test("the schema checks each part of a bundle", () => {
  assert.deepEqual(codes(bundle()), []);
  assert.deepEqual(codes({ ...bundle(), time: "now" }), ["schema/additionalProperties /time"]);
  const { coverage: _coverage, ...withoutCoverage } = bundle();
  assert.deepEqual(codes(withoutCoverage), ["schema/required /coverage"]);
  assert.deepEqual(codes(bundle({ inputs: { ...bundle().inputs, build: "4f2c1a" } })), [
    "schema/pattern /inputs/build",
  ]);
  assert.deepEqual(codes(bundle({ inputs: { ...bundle().inputs, contracts: [] } })), [
    "schema/minItems /inputs/contracts",
  ]);
  const [observation] = bundle().observations;
  assert.ok(observation);
  assert.deepEqual(codes(bundle({ observations: [{ ...observation, outcome: "pass" }] })), []);
  assert.deepEqual(
    codes({ ...bundle(), observations: [{ ...observation, outcome: "probably" }] }),
    ["schema/enum /observations/0/outcome"],
  );
});

test("a scenario cannot be both checked and not checked, or observed without being checked", () => {
  assert.deepEqual(
    codes(
      bundle({
        coverage: {
          checked: ["checkout-default"],
          notChecked: [{ scenario: "checkout-default", reason: "x" }],
        },
      }),
    ),
    ["bundle/scenario-listed-twice /coverage/notChecked/0/scenario"],
  );
  assert.deepEqual(
    codes(
      bundle({
        coverage: { checked: [], notChecked: [{ scenario: "checkout-default", reason: "x" }] },
      }),
    ),
    ["bundle/observation-outside-coverage /observations/0/scenario"],
  );
});

test("an observation for a contract the run did not record is refused (INV-5)", () => {
  const [observation] = bundle().observations;
  assert.ok(observation);
  assert.deepEqual(codes(bundle({ observations: [{ ...observation, contract: "other-card" }] })), [
    "bundle/observation-without-contract /observations/0/contract",
  ]);
});

test("evidence files are written to a folder named after the run", () => {
  const dir = tempDir();
  const written = writeBundle(dir, bundle(), [{ name: "shot.png", data: Buffer.from("png") }]);
  assert.ok(written.ok);
  assert.deepEqual(readdirSync(dir).sort(), [bundle().run, `${bundle().run}.json`]);
  assert.equal(readFileSync(join(dir, bundle().run, "shot.png"), "utf8"), "png");
});

test("a refused write leaves the first run's evidence alone", () => {
  const dir = tempDir();
  assert.ok(writeBundle(dir, bundle(), [{ name: "shot.png", data: Buffer.from("first") }]).ok);
  assert.ok(!writeBundle(dir, bundle(), [{ name: "shot.png", data: Buffer.from("second") }]).ok);
  assert.equal(readFileSync(join(dir, bundle().run, "shot.png"), "utf8"), "first");
});
