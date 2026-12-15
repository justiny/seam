// P22: the signatures command cites a rule, and the delegate command merges under one. Both
// read the rule, owners and contracts from the checkout, and the scans through the index.

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FakeGitHub, loadContract } from "@seam/core";
import { run } from "./index.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const CSS = "examples/checkout/src/components/plan-card.css";
const HEAD = "b".repeat(40);
const BASE = "a".repeat(40);

const loaded = loadContract(join(repoRoot, ".seam", "contracts", "plan-card.json"));
assert.ok(loaded.ok);
const contract = loaded.contract;
const good = readFileSync(join(repoRoot, CSS), "utf8");
const faulty = good.replace("padding: var(--space-6);", "padding: 24px;");
assert.notEqual(good, faulty);

function bundle(build: string, runner: string, stamp: string) {
  return {
    run: `${stamp}-${runner}-${build.slice(0, 7)}`,
    runner,
    scanner: "0.0.0",
    inputs: {
      target: "http://127.0.0.1:4173",
      build,
      contracts: [
        { id: contract.id, revision: contract.revision, commit: build, tokens: "7cb1cdf156c3" },
      ],
    },
    coverage: { checked: [...contract.scenarios], notChecked: [] },
    observations: contract.scenarios.map((scenario) => ({
      contract: contract.id,
      requirement: "padding-rendered",
      scenario,
      check: "style-equals-token",
      expected: "24px",
      observed: runner === "local" ? "99px" : "24px",
      outcome: "pass",
    })),
  };
}

/** A checkout of the base branch: signed files with the agent and the rule, and the scans. */
async function baseCheckout(withRule = true): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), "seam-delegate-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  const ownersPath = join(root, ".seam", "owners.json");
  const owners = JSON.parse(readFileSync(ownersPath, "utf8"));
  writeFileSync(ownersPath, JSON.stringify({ ...owners, agents: ["seam-bot"] }));
  rmSync(join(root, ".seam", "rules"), { recursive: true, force: true });
  if (withRule) {
    mkdirSync(join(root, ".seam", "rules"));
    writeFileSync(
      join(root, ".seam", "rules", "token-swap.json"),
      JSON.stringify({
        name: "token-swap",
        agent: "seam-bot",
        action: "merge",
        conditions: { contract: "plan-card", change: "literal-to-token", rendered: "unchanged" },
        signedBy: ["justiny"],
      }),
    );
  }
  mkdirSync(join(root, "seam-bundles"));
  // The deployed scan, and a newer scan made on this machine that must not be compared with.
  for (const each of [
    bundle(BASE, "hosted", "20261215T010000000Z"),
    bundle(BASE, "local", "20261215T020000000Z"),
  ]) {
    writeFileSync(join(root, "seam-bundles", `${each.run}.json`), JSON.stringify(each));
  }
  assert.equal((await run(["index", "rebuild"], root)).exitCode, 0);
  return root;
}

function botPull(after = good) {
  const github = new FakeGitHub([{ number: 12, url: "https://example.test/pull/12", body: "" }]);
  github.details.set(12, {
    number: 12,
    title: "Fix padding-binding",
    author: { login: "seam-bot", bot: false },
    headSha: HEAD,
    changedFiles: [CSS],
    reviews: [],
    baseRef: "main",
    open: true,
  });
  github.files.set(`main:${CSS}`, faulty);
  github.files.set(`${HEAD}:${CSS}`, after);
  github.scans.set(HEAD, bundle(HEAD, "hosted", "20261215T030000000Z"));
  github.commitChecks.set(HEAD, [
    { name: "seam/contract", state: "success" },
    { name: "seam/scan", state: "success" },
  ]);
  github.viewerPerson = { login: "seam-bot", bot: false };
  return github;
}

test("signatures: a matching bot pull request is green and the status cites the rule", async () => {
  const github = botPull();
  const result = await run(["signatures", "--pr", "12", "--post"], await baseCheckout(), {
    github,
  });
  assert.equal(
    result.stdout,
    "#12  satisfied under rule token-swap\n  The author seam-bot is a bot account and counts for no group.\n  Satisfied under rule token-swap, signed by justiny.\n",
  );
  assert.deepEqual(github.statuses[0]?.status, {
    state: "success",
    context: "seam/signatures",
    description: "Satisfied under rule token-swap, signed by justiny.",
  });
});

test("signatures: a bot pull request outside the rule is red until a person approves", async () => {
  const github = botPull(faulty.replace("padding: 24px;", "padding: 32px;"));
  const root = await baseCheckout();
  const result = await run(["signatures", "--pr", "12", "--post"], root, { github });
  assert.match(result.stdout, /^#12 {2}waiting for a person\n/);
  assert.match(result.stdout, /Rule token-swap does not cover it: Line 7 of/);
  assert.deepEqual(github.statuses[0]?.status, {
    state: "failure",
    context: "seam/signatures",
    description: "Waiting for an approval from justiny.",
  });
});

test("signatures: after the rule file is deleted, the same pull request is blocked", async () => {
  const github = botPull();
  const result = await run(["signatures", "--pr", "12", "--post"], await baseCheckout(false), {
    github,
  });
  assert.match(result.stdout, /No rule on the base branch names seam-bot as its agent\./);
  assert.equal(github.statuses[0]?.status.state, "failure");
});

test("delegate merges a covered pull request as the bot, and names the rule and its signer", async () => {
  const bot = botPull();
  const result = await run(["delegate", "--pr", "12"], await baseCheckout(), { bot });
  assert.deepEqual(
    [result.exitCode, result.stdout],
    [0, "merged #12 as merge-12 under rule token-swap, signed by justiny\n"],
  );
  assert.equal(bot.merges.length, 1);
  assert.match(bot.merges[0]?.message ?? "", /^Seam-Rule: token-swap$/m);
});

test("delegate refuses what no rule covers, and says why", async () => {
  const outside = botPull(faulty.replace("padding: 24px;", "padding: 32px;"));
  const refused = await run(["delegate", "--pr", "12"], await baseCheckout(), { bot: outside });
  assert.equal(refused.exitCode, 1);
  assert.match(refused.stderr, /^seam delegate: #12 was not merged\n/);
  assert.match(refused.stderr, /needs an approval from justiny/);
  assert.equal(outside.merges.length, 0);

  const revoked = botPull();
  assert.equal(
    (await run(["delegate", "--pr", "12"], await baseCheckout(false), { bot: revoked })).exitCode,
    1,
  );
  assert.equal(revoked.merges.length, 0);
});

test("delegate needs a number and the bot's token", async () => {
  const root = await baseCheckout();
  assert.equal((await run(["delegate"], root)).exitCode, 2);
  assert.equal((await run(["delegate", "--pr", "x"], root)).exitCode, 2);
  const none = await run(["delegate", "--pr", "12"], root, { env: {} });
  assert.deepEqual(
    [none.exitCode, none.stderr],
    [
      1,
      "seam delegate: merging needs a GitHub origin remote and a bot's token in SEAM_BOT_TOKEN\n",
    ],
  );
});
