// A contract may move ahead of the code. A pull request that changes only signed files does
// not block on a requirement it changed. Each case here runs in a real git repository.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  type Contract,
  changedRequirements,
  gateBundle,
  gateMarkdown,
  loadBundle,
} from "@seam/core";
import { run } from "./index.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const CONTRACT = join(".seam", "contracts", "plan-card.json");

function repo() {
  const root = mkdtempSync(join(tmpdir(), "seam-ahead-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], {
      cwd: root,
      encoding: "utf8",
    });
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  writeFileSync(join(root, "card.css"), ".action { min-height: 44px; }\n");
  writeFileSync(join(root, ".gitignore"), "out/\n");
  git("init", "--quiet", "--initial-branch=main");
  git("add", ".");
  git("commit", "--quiet", "-m", "base");
  git("switch", "--quiet", "-c", "change");
  const read = (): Contract => JSON.parse(readFileSync(join(root, CONTRACT), "utf8"));
  const write = (contract: Contract) =>
    writeFileSync(join(root, CONTRACT), JSON.stringify(contract));
  /** Tightens the button's minimum size, as a signed intent would, whatever it is today. */
  const tighten = () => {
    const contract = read();
    write({
      ...contract,
      revision: contract.revision + 1,
      requirements: contract.requirements.map((r) =>
        r.id === "target-size" && r.kind === "min-size"
          ? { ...r, width: r.width + 4, height: r.height + 4 }
          : r,
      ),
    });
  };
  /** Writes a bundle in which the given requirements fail, and returns the gate's answer. */
  const gate = async (failing: string[], ...flags: string[]) => {
    const contract = read();
    const bundle = {
      run: "20261213T224510123Z-hosted-4f2c1a0",
      runner: "hosted",
      scanner: "0.1.0",
      inputs: {
        target: "http://127.0.0.1:4173",
        build: "4f2c1a0".padEnd(40, "0"),
        contracts: [
          {
            id: contract.id,
            revision: contract.revision,
            commit: "4f2c1a0".padEnd(40, "0"),
            tokens: "7cb1cdf156c3",
          },
        ],
      },
      coverage: { checked: ["checkout-default"], notChecked: [] },
      observations: ["target-size", "padding-rendered"].map((requirement) => ({
        contract: contract.id,
        requirement,
        scenario: "checkout-default",
        check: "x",
        expected: "e",
        observed: "o",
        outcome: failing.includes(requirement) ? "fail" : "pass",
      })),
    };
    mkdirSync(join(root, "out"), { recursive: true });
    writeFileSync(join(root, "out", `${bundle.run}.json`), JSON.stringify(bundle));
    return run(["gate", "out", ...flags], root);
  };
  return { root, git, read, write, tighten, gate };
}

test("a contract-only change does not block on a requirement it changed", async () => {
  const { git, tighten, gate } = repo();
  tighten();
  git("commit", "--quiet", "-am", "Require a larger button");
  const result = await gate(["target-size"], "--ahead-of", "main");
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /^clear: 0 failed, 1 passed/);
  assert.match(result.stdout, /^ {2}ahead {9}checkout-default {2}target-size/m);
  assert.match(result.stdout, /The contract is ahead of the code/);

  // Without being told the base, the gate blocks as it always did.
  const plain = await gate(["target-size"]);
  assert.equal(plain.exitCode, 1);
  assert.match(plain.stdout, /^blocked: 1 failed/);
});

test("a failure on a requirement the change did not touch still blocks", async () => {
  const { git, tighten, gate } = repo();
  tighten();
  git("commit", "--quiet", "-am", "Require a larger button");
  const result = await gate(["target-size", "padding-rendered"], "--ahead-of", "main");
  assert.equal(result.exitCode, 1);
  assert.match(result.stdout, /^blocked: 1 failed/);
  assert.match(result.stdout, /^ {2}fail {10}checkout-default {2}padding-rendered/m);
  assert.match(result.stdout, /^ {2}ahead {9}checkout-default {2}target-size/m);
});

test("a change that also touches code excuses nothing, committed or not", async () => {
  const committed = repo();
  committed.tighten();
  writeFileSync(join(committed.root, "card.css"), ".action { min-height: 40px; }\n");
  committed.git("commit", "--quiet", "-am", "Require a larger button, and shrink it");
  const first = await committed.gate(["target-size"], "--ahead-of", "main");
  assert.equal(first.exitCode, 1);
  assert.match(first.stdout, /This change also touches card\.css, so every failure blocks\./);

  const dirty = repo();
  dirty.tighten();
  dirty.git("commit", "--quiet", "-am", "Require a larger button");
  writeFileSync(join(dirty.root, "card.css"), ".action { min-height: 40px; }\n");
  assert.equal((await dirty.gate(["target-size"], "--ahead-of", "main")).exitCode, 1);
});

test("a brand-new contract is ahead in every requirement, and an edited revision alone in none", async () => {
  const added = repo();
  const contract = added.read();
  const second = join(added.root, ".seam", "contracts", "other.json");
  writeFileSync(second, JSON.stringify({ ...contract, id: "other" }));
  added.git("add", ".");
  added.git("commit", "--quiet", "-m", "A second contract");
  // The bundle's observations are for plan-card, which did not change.
  assert.equal((await added.gate(["target-size"], "--ahead-of", "main")).exitCode, 1);
  assert.deepEqual(
    [...changedRequirements(undefined, contract)],
    contract.requirements.map((r) => r.id),
  );

  const bumped = repo();
  bumped.write({ ...bumped.read(), revision: bumped.read().revision + 1 });
  bumped.git("commit", "--quiet", "-am", "Raise the revision only");
  assert.equal((await bumped.gate(["target-size"], "--ahead-of", "main")).exitCode, 1);
});

test("a base that cannot be found is an error, not a pass", async () => {
  const { tighten, git, gate } = repo();
  tighten();
  git("commit", "--quiet", "-am", "Require a larger button");
  const missing = await gate(["target-size"], "--ahead-of", "origin/nope");
  assert.equal(missing.exitCode, 1);
  assert.match(missing.stderr, /^seam gate: cannot compare with origin\/nope/);
  assert.equal((await gate(["target-size"], "--ahead-of", "--upload-pack=x")).exitCode, 2);
});

test("the summary names what is ahead, and a signed exception still comes first", async () => {
  const { root, tighten, git, gate, read } = repo();
  tighten();
  git("commit", "--quiet", "-am", "Require a larger button");
  await gate(["target-size"]);
  const loaded = loadBundle(join(root, "out", "20261213T224510123Z-hosted-4f2c1a0.json"));
  assert.ok(loaded.ok);
  const ahead = new Map([["plan-card", new Set(["target-size"])]]);
  const result = gateBundle(loaded.bundle, [read()], ahead);
  assert.deepEqual([result.clear, result.failed.length, result.ahead.length], [true, 0, 1]);
  assert.match(gateMarkdown(loaded.bundle, result), /### Ahead of the code\n\nThis pull request/);

  const excepted = {
    ...read(),
    exceptions: [{ requirement: "target-size", reason: "Agreed for now." }],
  };
  const covered = gateBundle(loaded.bundle, [excepted], ahead);
  assert.deepEqual([covered.ahead.length, covered.excepted.length], [0, 1]);
});
