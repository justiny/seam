// P21: the implement commands, end to end, with a stand-in for the coding agent. The stand-in
// edits the copy it is handed, as the real agent does. No test here runs a model.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type Bundle, FakeGitHub, type ImplementInput, isRecord, rebuildIndex } from "@seam/core";
import { collectChanges } from "./implement.ts";
import { run } from "./index.ts";
import { type ModelOptions, type ModelResult, modelArgs, WRITABLE_SETTINGS } from "./model.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const KEY = "plan-card/padding-binding/checkout-default/token-binding";
const CSS = "examples/checkout/src/components/plan-card.css";
const PAGE = "examples/checkout/src/checkout.css";
const CONTRACT = ".seam/contracts/plan-card.json";
const RUN = "20261214T224510122Z-hosted-5a5a5a5";
const REVISION: number = JSON.parse(readFileSync(join(repoRoot, CONTRACT), "utf8")).revision;

const git = (root: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/**
 * A git checkout holding the signed files and the example with the token fault planted, and
 * one scan in which the binding check failed. The scan data is not committed.
 */
function fixtureRoot(): { root: string; head: string } {
  const root = mkdtempSync(join(tmpdir(), "seam-implement-cli-"));
  for (const path of [".seam", "tokens", "examples/checkout/src"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
  const faulty = readFileSync(join(root, CSS), "utf8").replace(
    "padding: var(--space-6);",
    "padding: 24px;",
  );
  assert.ok(faulty.includes("padding: 24px;"));
  writeFileSync(join(root, CSS), faulty);
  git(root, "init", "-q", "-b", "main");
  git(root, "add", ".seam", "tokens", "examples");
  git(root, "-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "faulty");
  const head = git(root, "rev-parse", "HEAD").trim();
  const bundle: Bundle = {
    run: RUN,
    runner: "hosted",
    scanner: "0.1.0",
    inputs: {
      target: "https://example.test",
      build: head,
      contracts: [{ id: "plan-card", revision: REVISION, commit: head, tokens: "7cb1cdf156c3" }],
    },
    coverage: { checked: ["checkout-default"], notChecked: [] },
    observations: [
      {
        contract: "plan-card",
        requirement: "padding-binding",
        scenario: "checkout-default",
        check: "token-binding",
        expected: "space.6",
        observed: "literal 24px",
        outcome: "fail",
        evidence: `${CSS}:7`,
      },
    ],
  };
  mkdirSync(join(root, "seam-bundles"));
  writeFileSync(join(root, "seam-bundles", `${RUN}.json`), JSON.stringify(bundle));
  assert.equal(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok, true);
  return { root, head };
}

const isInput = (value: unknown): value is ImplementInput =>
  isRecord(value) && Array.isArray(value.editable);

/** An agent that does `work` in its copy and then answers. */
const agent =
  (work: (dir: string) => void, answer: Record<string, unknown> = {}) =>
  async (options: ModelOptions): Promise<ModelResult> => {
    assert.ok(isInput(options.input));
    assert.ok(options.workdir !== undefined);
    work(options.workdir);
    return {
      ok: true,
      model: "stand-in",
      costUsd: 0.09,
      output: {
        findingKey: options.input.finding.key,
        outcome: "changed",
        summary: "The padding now uses the token.",
        rationale: "Line 7 held a literal value.",
        ...answer,
      },
    };
  };

const fixIt = (dir: string) => {
  const path = join(dir, CSS);
  writeFileSync(
    path,
    readFileSync(path, "utf8").replace("padding: 24px;", "padding: var(--space-6);"),
  );
};

function botGitHub(root: string, head: string): FakeGitHub {
  const bot = new FakeGitHub([]);
  bot.viewerPerson = { login: "seam-bot", bot: false };
  bot.files.set(
    "main:.seam/owners.json",
    readFileSync(join(repoRoot, ".seam/owners.json"), "utf8"),
  );
  bot.files.set(
    "main:.seam/contracts/plan-card.json",
    readFileSync(join(repoRoot, ".seam/contracts/plan-card.json"), "utf8"),
  );
  bot.branches.set("main", head);
  bot.files.set(`main:${CSS}`, readFileSync(join(root, CSS), "utf8"));
  return bot;
}

test("implement run hands the agent a copy of the commit and records the one file that differs", async () => {
  const { root, head } = fixtureRoot();
  const before = readFileSync(join(root, CSS), "utf8");
  // Uncommitted work in the checkout is not part of the commit, so the agent never sees it.
  writeFileSync(join(root, "notes.txt"), "private");

  let given: ModelOptions | undefined;
  const ran = await run(["implement", "run", KEY, "--out", "change.json"], root, {
    env: {
      PATH: "/usr/bin",
      GITHUB_TOKEN: "ghs_x",
      SEAM_BOT_TOKEN: "ghp_bot",
      CLAUDE_CODE_OAUTH_TOKEN: "t",
    },
    model: async (options) => {
      given = options;
      const dir = options.workdir ?? "";
      assert.equal(existsSync(join(dir, ".git")), false);
      assert.equal(existsSync(join(dir, "seam.db")), false);
      assert.equal(existsSync(join(dir, "notes.txt")), false);
      assert.ok(readFileSync(join(dir, CSS), "utf8").includes("padding: 24px;"));
      return agent(fixIt)(options);
    },
  });
  assert.equal(ran.exitCode, 0, ran.stderr);
  assert.equal(
    ran.stdout,
    `agent environment, values masked:\nCLAUDE_CODE_OAUTH_TOKEN=***\nPATH=***\nwrote change.json (model stand-in, about 0.090 USD)\nfiles that differ: ${CSS}\nIt is unchecked until \`seam implement check\` passes.\n`,
  );
  assert.equal(given?.agentDir, join(".seam", "agents", "implement"));
  // The real checkout is untouched, and the copy is gone.
  assert.equal(readFileSync(join(root, CSS), "utf8"), before);
  assert.equal(existsSync(given?.workdir ?? ""), false);

  const saved = JSON.parse(readFileSync(join(root, "change.json"), "utf8"));
  assert.deepEqual([saved.findingKey, saved.base, saved.removed], [KEY, head, []]);
  assert.deepEqual(
    saved.files.map((file: { path: string }) => file.path),
    [CSS],
  );
  assert.ok(saved.files[0].text.includes("padding: var(--space-6);"));

  const checked = await run(["implement", "check", KEY, "change.json"], root);
  assert.equal(checked.exitCode, 0, checked.stderr);
  assert.equal(
    checked.stdout,
    `ok    changes ${CSS}\nThe agent says: The padding now uses the token.\n`,
  );

  const input = await run(["implement", "input", KEY], root);
  assert.deepEqual(JSON.parse(input.stdout).editable, [
    "examples/checkout/src/components/PlanCard.ts",
    CSS,
  ]);
  assert.equal((await run(["implement", "run", KEY], root)).exitCode, 2);
  assert.equal((await run(["implement", "run", "not a key", "--out", "x"], root)).exitCode, 2);
  assert.equal((await run(["implement", "merge", KEY, "change.json"], root)).exitCode, 2);
  const failed = await run(["implement", "run", KEY, "--out", "x.json"], root, {
    model: async () => ({ ok: false, message: "the model run failed: no" }),
  });
  assert.equal(failed.stderr, "seam implement run: the model run failed: no\n");
  assert.equal(existsSync(join(root, "x.json")), false);
});

test("implement publish opens one labelled pull request as the bot for a checked change", async () => {
  const { root, head } = fixtureRoot();
  const bot = botGitHub(root, head);
  await run(["implement", "run", KEY, "--out", "change.json"], root, { model: agent(fixIt) });
  const published = await run(["implement", "publish", KEY, "change.json"], root, { bot });
  assert.equal(published.exitCode, 0, published.stderr);
  assert.equal(
    published.stdout,
    `opened #101 https://example.test/pull/101\nattempt 1 of 2, changing ${CSS}\nThe scan on it decides whether it works.\n`,
  );
  assert.deepEqual(bot.labels.get(101), ["seam-implement"]);
  assert.equal(bot.puts.length, 1);
  assert.ok(bot.puts[0]?.text.includes("padding: var(--space-6);"));
  assert.match(bot.opened[0]?.body ?? "", new RegExp(`^Seam-Finding: ${KEY}$`, "m"));

  const again = await run(["implement", "publish", KEY, "change.json"], root, { bot });
  assert.match(again.stdout, /^no new pull request: #101 is open and already names this finding\./);
  assert.equal(bot.opened.length, 1);
  const none = await run(["implement", "publish", KEY, "change.json"], root, { env: {} });
  assert.match(none.stderr, /SEAM_BOT_TOKEN/);
});

// Exit check: a diff that touches .seam/ is rejected before any pull request opens.
test("a run that wrote under .seam/, outside the source, or left a link opens no pull request", async () => {
  const { root, head } = fixtureRoot();
  const bot = botGitHub(root, head);
  const refusedFor = async (work: (dir: string) => void) => {
    await run(["implement", "run", KEY, "--out", "change.json"], root, { model: agent(work) });
    const published = await run(["implement", "publish", KEY, "change.json"], root, { bot });
    assert.equal(published.exitCode, 1);
    assert.equal(published.stdout, "");
    return published.stderr;
  };

  const signed = await refusedFor((dir) => {
    fixIt(dir);
    const path = join(dir, CONTRACT);
    writeFileSync(path, readFileSync(path, "utf8").replace('"space.6"', '"space.5"'));
  });
  assert.ok(
    signed.includes(`implement/signed-file  /files  ${CONTRACT} is a signed file.`),
    signed,
  );

  const page = await refusedFor((dir) => {
    fixIt(dir);
    writeFileSync(join(dir, PAGE), "body { margin: 0 }\n");
  });
  assert.ok(page.includes(`implement/outside-source  /files  ${PAGE} is outside`), page);

  const tokens = await refusedFor((dir) => writeFileSync(join(dir, "tokens/tokens.json"), "{}"));
  assert.ok(tokens.includes("implement/outside-source  /files  tokens/tokens.json"), tokens);

  const added = await refusedFor((dir) => {
    fixIt(dir);
    writeFileSync(join(dir, "examples/checkout/src/components/extra.css"), "a{}");
  });
  assert.ok(added.includes("implement/outside-source"), added);

  // A stylesheet swapped for a link is never read. It counts as a deleted file.
  const linked = await refusedFor((dir) => {
    rmSync(join(dir, CSS));
    symlinkSync("/etc/hosts", join(dir, CSS));
  });
  assert.ok(linked.includes(`implement/removed-file  /removed  ${CSS} was deleted`), linked);
  assert.equal(JSON.parse(readFileSync(join(root, "change.json"), "utf8")).files.length, 0);

  assert.deepEqual([bot.opened.length, bot.puts.length, bot.branches.size], [0, 0, 1]);
});

test("an out-of-reach answer opens no pull request and names the file", async () => {
  const { root, head } = fixtureRoot();
  const bot = botGitHub(root, head);
  await run(["implement", "run", KEY, "--out", "change.json"], root, {
    model: agent(() => {}, {
      outcome: "out-of-reach",
      summary: "I changed nothing. A page rule sets the padding.",
      causeFile: PAGE,
    }),
  });
  const published = await run(["implement", "publish", KEY, "change.json"], root, { bot });
  assert.equal(published.exitCode, 0, published.stderr);
  assert.equal(
    published.stdout,
    `no pull request: out of reach. The agent places the cause in ${PAGE}, which is outside this contract's code and stylesheets.\nThe agent says: I changed nothing. A page rule sets the padding.\n`,
  );
  await run(["implement", "run", KEY, "--out", "change.json"], root, {
    model: agent(() => {}, { outcome: "cannot-fix", summary: "No cause found." }),
  });
  const cannot = await run(["implement", "publish", KEY, "change.json"], root, { bot });
  assert.match(cannot.stdout, /^no pull request: the agent could not fix it\./);
  assert.equal(bot.opened.length, 0);
});

// Exit check: a fix that fails the scan is reported as failed and never as done.
test("implement status reports a failed scan as failed, and the third attempt is refused", async () => {
  const { root, head } = fixtureRoot();
  const bot = botGitHub(root, head);
  // A change that is allowed and wrong: still a literal value.
  const wrong = (dir: string) => {
    const path = join(dir, CSS);
    writeFileSync(path, readFileSync(path, "utf8").replace("padding: 24px;", "padding: 1.5rem;"));
  };
  await run(["implement", "run", KEY, "--out", "change.json"], root, {
    model: agent(wrong, { summary: "Fixed. The finding is resolved." }),
  });
  assert.equal(
    (await run(["implement", "publish", KEY, "change.json"], root, { bot })).exitCode,
    0,
  );

  const waiting = await run(["implement", "status", KEY], root, { github: bot });
  assert.equal(waiting.exitCode, 0, waiting.stderr);
  assert.equal(
    waiting.stdout,
    `finding ${KEY} is change-pending\nattempt 1  #101  waiting: seam/scan has not finished\n`,
  );
  bot.commitChecks.set("head-101", [{ name: "seam/scan", state: "failure" }]);
  const failed = await run(["implement", "status", KEY], root, { github: bot });
  assert.equal(failed.exitCode, 1);
  assert.equal(
    failed.stdout,
    `finding ${KEY} is change-pending\nattempt 1  #101  failed: seam/scan failed on it\n`,
  );
  // The agent's own "fixed" appears nowhere in what the script reports.
  assert.doesNotMatch(failed.stdout, /fixed|resolved|done/i);

  bot.close(101);
  await run(["implement", "publish", KEY, "change.json"], root, { bot });
  bot.close(102);
  const third = await run(["implement", "publish", KEY, "change.json"], root, { bot });
  assert.equal(third.exitCode, 1);
  assert.equal(
    third.stderr,
    "seam implement publish: both attempts for this finding are used (#101 and #102). A person takes it from here.\n",
  );
  assert.equal(bot.opened.length, 2);
  const after = await run(["implement", "status", KEY], root, { github: bot });
  assert.equal(
    after.stdout,
    `finding ${KEY} is open\nattempt 1  #101  failed: seam/scan failed on it\nattempt 2  #102  closed: closed without merging\n`,
  );
});

test("a change made from another commit, or a tampered record, is refused", async () => {
  const { root, head } = fixtureRoot();
  const bot = botGitHub(root, head);
  await run(["implement", "run", KEY, "--out", "change.json"], root, { model: agent(fixIt) });
  const saved = JSON.parse(readFileSync(join(root, "change.json"), "utf8"));
  const publishing = async (value: unknown) => {
    writeFileSync(join(root, "change.json"), JSON.stringify(value));
    return (await run(["implement", "publish", KEY, "change.json"], root, { bot })).stderr;
  };
  assert.ok(
    (await publishing({ ...saved, base: "0".repeat(40) })).includes("implement/stale-base"),
  );
  assert.ok(
    (
      await publishing({
        ...saved,
        files: [...saved.files, { path: ".seam/owners.json", text: "{}" }],
      })
    ).includes("implement/signed-file"),
  );
  assert.ok((await publishing(saved.answer)).includes("implement/not-a-change-set"));
  writeFileSync(join(root, "change.json"), "{");
  assert.equal((await run(["implement", "check", KEY, "change.json"], root)).exitCode, 1);
  assert.equal(bot.opened.length, 0);
});

test("comparing two folders finds changed, new and missing files, and never follows a link", () => {
  const before = mkdtempSync(join(tmpdir(), "seam-before-"));
  const after = mkdtempSync(join(tmpdir(), "seam-after-"));
  for (const dir of [before, after]) {
    mkdirSync(join(dir, "a/b"), { recursive: true });
    writeFileSync(join(dir, "a/b/same.txt"), "same");
    writeFileSync(join(dir, "a/changed.txt"), "old");
    writeFileSync(join(dir, "gone.txt"), "x");
    writeFileSync(join(dir, "linked.txt"), "x");
  }
  writeFileSync(join(after, "a/changed.txt"), "new");
  writeFileSync(join(after, "a/b/added.txt"), "added");
  rmSync(join(after, "gone.txt"));
  rmSync(join(after, "linked.txt"));
  symlinkSync("/etc/hosts", join(after, "linked.txt"));
  symlinkSync("/etc", join(after, "dir-link"));
  assert.deepEqual(collectChanges(before, after), {
    files: [
      { path: "a/b/added.txt", text: "added" },
      { path: "a/changed.txt", text: "new" },
    ],
    removed: ["dir-link", "gone.txt", "linked.txt"],
  });
});

test("a writable run accepts edits in its folder, blocks paths outside it, and keeps the tool list", () => {
  const dir = join(repoRoot, ".seam", "agents", "implement");
  const args = modelArgs(dir, "m", true);
  const after = (flag: string) => args[args.indexOf(flag) + 1];
  assert.equal(after("--tools"), "Read,Edit,Glob,Grep");
  assert.equal(after("--permission-mode"), "acceptEdits");
  assert.deepEqual(JSON.parse(after("--settings") ?? ""), WRITABLE_SETTINGS);
  assert.deepEqual(WRITABLE_SETTINGS.permissions, {
    blockReadsOutsideWorkingDirectories: true,
    blockWritesOutsideWorkingDirectories: true,
  });
  for (const flag of [
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--no-session-persistence",
  ]) {
    assert.ok(args.includes(flag), flag);
  }
  assert.equal(after("--setting-sources"), "");
  // A run with no folder of its own is as it was: no settings, and everything denied.
  const plain = modelArgs(dir, "m");
  assert.equal(plain[plain.indexOf("--permission-mode") + 1], "dontAsk");
  assert.equal(plain.includes("--settings"), false);
});
