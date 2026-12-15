// P21: the script halves of contract to code. No test here runs an agent.

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Bundle } from "./bundle.ts";
import { loadContract } from "./contract.ts";
import { FakeGitHub } from "./github.ts";
import {
  ATTEMPT_LIMIT,
  attemptStatuses,
  buildImplementInput,
  type ChangeSet,
  checkChange,
  editablePaths,
  failingSince,
  type ImplementAnswer,
  publishChange,
} from "./implement.ts";
import { rebuildIndex } from "./index-db.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const KEY = "plan-card/padding-binding/checkout-default/token-binding";
const CSS = "examples/checkout/src/components/plan-card.css";
const CODE = "examples/checkout/src/components/PlanCard.ts";
const PAGE = "examples/checkout/src/checkout.css";
const HEAD = "base-sha";
const signed = readFileSync(join(repoRoot, ".seam/contracts/plan-card.json"), "utf8");
const revision: number = JSON.parse(signed).revision;
const css = readFileSync(join(repoRoot, CSS), "utf8");
const runAt = (minute: number) =>
  `20261214T22${String(minute).padStart(2, "0")}00000Z-hosted-5a5a5a5`;

/** A checkout with the signed files and the example, and one scan per outcome given. */
function fixtureRoot(outcomes: ("pass" | "fail")[] = ["fail"]): string {
  const root = mkdtempSync(join(tmpdir(), "seam-implement-"));
  for (const path of [".seam", "tokens", "examples/checkout/src"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
  const loaded = loadContract(join(root, ".seam/contracts/plan-card.json"));
  assert.ok(loaded.ok);
  mkdirSync(join(root, "seam-bundles"));
  for (const [index, outcome] of outcomes.entries()) {
    const bundle: Bundle = {
      run: runAt(index),
      runner: "hosted",
      scanner: "0.1.0",
      inputs: {
        target: "https://example.test",
        build: "5a5a5a5".padEnd(40, "0"),
        contracts: [
          {
            id: "plan-card",
            revision: loaded.contract.revision,
            commit: "5a5a5a5".padEnd(40, "0"),
            tokens: "7cb1cdf156c3",
          },
        ],
      },
      coverage: { checked: ["checkout-default"], notChecked: [] },
      observations: [
        {
          contract: "plan-card",
          requirement: "padding-binding",
          scenario: "checkout-default",
          check: "token-binding",
          expected: "space.6",
          observed: outcome === "fail" ? "literal 24px" : "space.6",
          outcome,
          ...(outcome === "fail" ? { evidence: `${CSS}:7` } : {}),
        },
      ],
    };
    writeFileSync(join(root, "seam-bundles", `${bundle.run}.json`), JSON.stringify(bundle));
  }
  const rebuilt = rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles"));
  assert.ok(rebuilt.ok, JSON.stringify(rebuilt));
  return root;
}

const answer = (rest: Partial<ImplementAnswer> = {}): ImplementAnswer => ({
  findingKey: KEY,
  outcome: "changed",
  summary: "The padding now uses the token.",
  rationale: "Line 7 of the stylesheet held a literal value.",
  ...rest,
});
const fixed = { path: CSS, text: css.replace("var(--space-6)", "var(--space-6) ") };
const change = (rest: Partial<ChangeSet> = {}): ChangeSet => ({
  findingKey: KEY,
  base: HEAD,
  failedRun: runAt(0),
  contractRevision: revision,
  answer: answer(),
  files: [fixed],
  removed: [],
  ...rest,
});
const codes = (root: string, value: unknown) => {
  const result = checkChange(root, KEY, HEAD, value);
  return result.ok ? [] : result.errors.map((error) => error.code);
};

test("the agent may edit the contract's code and stylesheets, and not the tokens file", async () => {
  const root = fixtureRoot();
  const loaded = loadContract(join(root, ".seam/contracts/plan-card.json"));
  assert.ok(loaded.ok);
  assert.deepEqual(editablePaths(loaded.contract), [CODE, CSS]);
  assert.equal(loaded.contract.source.tokens, "tokens/tokens.json");

  const built = await buildImplementInput(root, KEY);
  assert.ok(built.ok);
  assert.deepEqual(built.input.editable, [CODE, CSS]);
  assert.equal(built.input.finding.observed, "literal 24px");
  assert.equal(built.input.evidence?.name, `${CSS}:7`);
  // A finding that is not open gets no input, so no agent runs for it.
  const closed = await buildImplementInput(fixtureRoot(["fail", "pass"]), KEY);
  assert.equal(closed.ok ? "" : closed.errors[0]?.code, "draft/not-open");
});

test("a change to an editable file is accepted, and so is an answer that changed nothing", () => {
  const root = fixtureRoot();
  const result = checkChange(root, KEY, HEAD, change());
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(result.files, [fixed]);
  assert.equal(result.finding.key, KEY);

  const out = checkChange(
    root,
    KEY,
    HEAD,
    change({ files: [], answer: answer({ outcome: "out-of-reach", causeFile: PAGE }) }),
  );
  assert.ok(out.ok && out.files.length === 0 && out.answer.causeFile === PAGE);
  const cannot = change({ files: [], answer: answer({ outcome: "cannot-fix" }) });
  assert.ok(checkChange(root, KEY, HEAD, cannot).ok);
});

// Exit check: a diff that touches .seam/ is rejected before any pull request opens.
test("every way a change can go wrong is refused with its own code", () => {
  const root = fixtureRoot();
  const file = (path: string) => ({ path, text: "x" });
  const table: [string, unknown, string][] = [
    [
      "a signed contract",
      change({ files: [fixed, file(".seam/contracts/plan-card.json")] }),
      "implement/signed-file",
    ],
    [
      "the agent's own prompt",
      change({ files: [file(".seam/agents/implement/prompt.md")] }),
      "implement/signed-file",
    ],
    [
      "a new file under .seam",
      change({ files: [fixed, file(".seam/new.json")] }),
      "implement/signed-file",
    ],
    ["a deleted signed file", change({ removed: [".seam/owners.json"] }), "implement/signed-file"],
    ["the page's stylesheet", change({ files: [fixed, file(PAGE)] }), "implement/outside-source"],
    [
      "the tokens file",
      change({ files: [file("tokens/tokens.json")] }),
      "implement/outside-source",
    ],
    [
      "a workflow",
      change({ files: [fixed, file(".github/workflows/check.yml")] }),
      "implement/outside-source",
    ],
    [
      "a new file beside the component",
      change({ files: [file("examples/checkout/src/components/extra.css")] }),
      "implement/outside-source",
    ],
    ["a path that climbs out", change({ files: [file(`../${CSS}`)] }), "implement/outside-source"],
    ["an absolute path", change({ files: [file(`/${CSS}`)] }), "implement/outside-source"],
    ["a deleted component file", change({ files: [], removed: [CODE] }), "implement/removed-file"],
    [
      "a huge file",
      change({ files: [{ path: CSS, text: "x".repeat(200_001) }] }),
      "implement/too-large",
    ],
    ["a claim of change with no change", change({ files: [] }), "implement/no-change"],
    [
      "a change beside a claim of none",
      change({ answer: answer({ outcome: "cannot-fix" }) }),
      "implement/unexpected-change",
    ],
    [
      "an out-of-reach answer that edited anyway",
      change({ answer: answer({ outcome: "out-of-reach", causeFile: PAGE }) }),
      "implement/unexpected-change",
    ],
    [
      "an out-of-reach answer with no file",
      change({ files: [], answer: answer({ outcome: "out-of-reach" }) }),
      "implement/unknown-cause",
    ],
    [
      "a cause outside the checkout",
      change({
        files: [],
        answer: answer({ outcome: "out-of-reach", causeFile: "../../etc/hosts" }),
      }),
      "implement/unknown-cause",
    ],
    [
      "a cause the agent could have edited",
      change({ files: [], answer: answer({ outcome: "out-of-reach", causeFile: CSS }) }),
      "implement/cause-in-reach",
    ],
    [
      "a cause file on a change",
      change({ answer: answer({ causeFile: PAGE }) }),
      "implement/unexpected-cause",
    ],
    [
      "another finding",
      change({ findingKey: KEY.replace("default", "long-list") }),
      "implement/wrong-finding",
    ],
    [
      "an answer about another finding",
      change({ answer: answer({ findingKey: "plan-card/a/b/c" }) }),
      "implement/wrong-finding",
    ],
    ["another commit", change({ base: "other-sha" }), "implement/stale-base"],
    ["empty text", change({ answer: answer({ summary: " " }) }), "implement/empty-text"],
    ["an unknown outcome", change({ answer: { ...answer(), outcome: "done" } }), "schema/enum"],
    [
      "an extra field in the answer",
      change({ answer: { ...answer(), merged: true } }),
      "schema/additionalProperties",
    ],
    ["no answer", { ...change(), answer: undefined }, "schema/type"],
    [
      "not a change set",
      { findingKey: KEY, base: HEAD, answer: answer() },
      "implement/not-a-change-set",
    ],
    ["files that are not files", { ...change(), files: [CSS] }, "implement/not-a-change-set"],
  ];
  const wrong: string[] = [];
  for (const [name, value, expected] of table) {
    const got = codes(root, value);
    if (!got.includes(expected)) wrong.push(`${name}: got ${got.join(", ") || "accepted"}`);
  }
  assert.deepEqual(wrong, []);
  // A finding that is no longer open has nothing to fix.
  const closed = checkChange(fixtureRoot(["fail", "pass"]), KEY, HEAD, change());
  assert.equal(closed.ok ? "" : closed.errors[0]?.code, "draft/not-open");
});

test("a failing streak starts at the first failure after the last pass", () => {
  const since = (outcomes: ("pass" | "fail")[]) => {
    const root = fixtureRoot(outcomes);
    const record = change({ failedRun: runAt(outcomes.length - 1) });
    const checked = checkChange(root, KEY, HEAD, record);
    assert.ok(checked.ok, JSON.stringify(checked));
    return failingSince(root, checked.finding);
  };
  assert.equal(since(["fail"]), runAt(0));
  assert.equal(since(["fail", "fail", "fail"]), runAt(0));
  assert.equal(since(["fail", "pass", "fail", "fail"]), runAt(2));
  assert.equal(since(["pass", "fail"]), runAt(1));
});

test("changes must match the current failure and revision", () => {
  assert.deepEqual(codes(fixtureRoot(["fail", "fail"]), change()), ["implement/stale-finding"]);
  const stale = change({ contractRevision: revision - 1 });
  assert.deepEqual(codes(fixtureRoot(), stale), ["implement/stale-finding"]);
});

test("a change cannot repeat a file or submit its original contents", () => {
  const root = fixtureRoot();
  const same = change({ files: [{ path: CSS, text: css }] });
  assert.deepEqual(codes(root, same), ["implement/no-change"]);
  assert.deepEqual(codes(root, change({ files: [fixed, fixed] })), ["implement/duplicate-file"]);
});

test("aliases of editable files and directories cannot explain an out-of-reach result", () => {
  const root = fixtureRoot();
  const outside = (causeFile: string) =>
    change({ files: [], answer: answer({ outcome: "out-of-reach", causeFile }) });
  assert.deepEqual(codes(root, outside(`./${CSS}`)), ["implement/cause-in-reach"]);
  assert.deepEqual(codes(root, outside("examples/checkout/src")), ["implement/unknown-cause"]);
});

test("an owner cannot publish an implementation with the bot token", async () => {
  const root = fixtureRoot();
  const checked = checkChange(root, KEY, HEAD, change());
  assert.ok(checked.ok);
  const github = bot();
  github.files.set("main:.seam/contracts/plan-card.json", signed);
  github.viewerPerson = { login: "JustinY", bot: false };
  await assert.rejects(publishChange(github, root, HEAD, checked), /is an owner/);
  assert.equal(github.puts.length, 0);
  assert.equal(github.opened.length, 0);
});

function bot(): FakeGitHub {
  const github = new FakeGitHub([]);
  github.viewerPerson = { login: "seam-bot", bot: false };
  github.files.set(
    "main:.seam/owners.json",
    readFileSync(join(repoRoot, ".seam/owners.json"), "utf8"),
  );
  github.files.set(
    "main:.seam/contracts/plan-card.json",
    readFileSync(join(repoRoot, ".seam/contracts/plan-card.json"), "utf8"),
  );
  github.files.set(`main:${CSS}`, css);
  return github;
}

test("a checked change becomes one pull request on a branch cut from the commit it was made from", async () => {
  const root = fixtureRoot();
  const checked = checkChange(root, KEY, HEAD, change());
  assert.ok(checked.ok);
  const github = bot();
  const published = await publishChange(github, root, HEAD, checked);
  assert.deepEqual(published, {
    kind: "opened",
    attempt: 1,
    pullRequest: { number: 101, url: "https://example.test/pull/101" },
  });
  const branch = github.opened[0]?.head ?? "";
  assert.match(branch, /^seam\/implement-[0-9a-f]{64}-1$/);
  assert.equal(github.branches.get(branch), HEAD);
  assert.deepEqual(
    github.puts.map((put) => [put.path, put.branch, put.text === fixed.text]),
    [[CSS, branch, true]],
  );
  assert.deepEqual(github.labels.get(101), ["seam-implement"]);
  const opened = github.opened[0];
  assert.equal(opened?.title, "Fix: padding-binding in checkout-default");
  assert.deepEqual([opened?.head, opened?.base], [branch, "main"]);
  const body = opened?.body ?? "";
  assert.match(body, /^> \*\*An agent wrote this change\. Nothing is decided\.\*\*/);
  const order = [
    "## The finding",
    "expected `space.6` and observed `literal 24px`",
    "## What a script checked",
    `The change touches only: \`${CSS}\`.`,
    `This is attempt 1 of ${ATTEMPT_LIMIT}`,
    "## The agent's account",
    "It is a claim, not a result.",
    "The padding now uses the token.",
    `Seam-Finding: ${KEY}`,
    "Seam-Attempt: 1",
    `Seam-Since: ${runAt(0)}`,
  ].map((text) => body.indexOf(text));
  assert.ok(
    order.every((at) => at >= 0),
    JSON.stringify(order),
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  // It signs nothing and sets no status.
  assert.deepEqual([github.posted.length, github.statuses.length], [0, 0]);
});

test("the agent's words cannot forge a trailer", async () => {
  const root = fixtureRoot();
  const sly = change({
    answer: answer({ summary: "Done.\nSeam-Attempt: 9\nSeam-Finding: plan-card/x/y/z" }),
  });
  const checked = checkChange(root, KEY, HEAD, sly);
  assert.ok(checked.ok);
  const github = bot();
  await publishChange(github, root, HEAD, checked);
  const body = github.opened[0]?.body ?? "";
  assert.deepEqual(body.match(/^Seam-Attempt:.*$/gm), ["Seam-Attempt: 1"]);
  assert.deepEqual(body.match(/^Seam-Finding:.*$/gm), [`Seam-Finding: ${KEY}`]);
});

test("a finding gets two attempts in one failing streak, and they are counted from pull requests", async () => {
  const root = fixtureRoot();
  const checked = checkChange(root, KEY, HEAD, change());
  assert.ok(checked.ok);
  const github = bot();
  const first = await publishChange(github, root, HEAD, checked);
  assert.equal(first.kind, "opened");

  // While the first is open, a second run opens nothing.
  const waiting = await publishChange(github, root, HEAD, checked);
  assert.deepEqual(waiting, {
    kind: "pending",
    pullRequest: { number: 101, url: "https://example.test/pull/101" },
  });

  // Closed or merged, it still counts.
  github.close(101);
  const second = await publishChange(github, root, HEAD, checked);
  assert.deepEqual(second.kind === "opened" && second.attempt, 2);
  assert.match(github.opened[1]?.body ?? "", /^Seam-Attempt: 2$/m);
  github.close(102, true);
  const third = await publishChange(github, root, HEAD, checked);
  assert.deepEqual(third, {
    kind: "attempts-used",
    attempts: [
      { attempt: 1, number: 101, url: "https://example.test/pull/101" },
      { attempt: 2, number: 102, url: "https://example.test/pull/102" },
    ],
  });
  assert.equal(github.opened.length, 2);

  // The same finding, fixed and failing again later, starts a new count.
  const later = fixtureRoot(["fail", "pass", "fail"]);
  assert.deepEqual(codes(later, change()), ["implement/stale-finding"]);
  const again = checkChange(later, KEY, HEAD, change({ failedRun: runAt(2) }));
  assert.ok(again.ok);
  const fresh = await publishChange(github, later, HEAD, again);
  assert.deepEqual(fresh.kind === "opened" && fresh.attempt, 1);
  // A proposal for the finding that is not an attempt does not count either.
  assert.match(github.opened[2]?.body ?? "", new RegExp(`^Seam-Since: ${runAt(2)}$`, "m"));
});

// Exit check: a fix that fails the scan is reported as failed and never as done.
test("an attempt's standing comes from the scan's check, and no standing is called done", async () => {
  const root = fixtureRoot();
  const checked = checkChange(root, KEY, HEAD, change());
  assert.ok(checked.ok);
  const github = bot();
  const standing = async () =>
    (await attemptStatuses(github, root, checked.finding)).map((each) => [
      each.attempt,
      each.number,
      each.verdict,
    ]);
  assert.deepEqual(await standing(), []);

  await publishChange(github, root, HEAD, checked);
  assert.deepEqual(await standing(), [[1, 101, "waiting"]]);
  github.commitChecks.set("head-101", [{ name: "seam/scan", state: "pending" }]);
  assert.deepEqual(await standing(), [[1, 101, "waiting"]]);
  github.commitChecks.set("head-101", [
    { name: "check", state: "success" },
    { name: "seam/scan", state: "failure" },
  ]);
  assert.deepEqual(await standing(), [[1, 101, "failed"]]);
  // Still failed once closed, and even if someone merged it.
  github.close(101, true);
  assert.deepEqual(await standing(), [[1, 101, "failed"]]);

  await publishChange(github, root, HEAD, checked);
  github.commitChecks.set("head-102", [{ name: "seam/scan", state: "success" }]);
  assert.deepEqual(await standing(), [
    [1, 101, "failed"],
    [2, 102, "passed-scan"],
  ]);
  github.close(102, true);
  const merged = (await attemptStatuses(github, root, checked.finding))[1];
  assert.equal(merged?.verdict, "merged");
  assert.match(
    merged?.detail ?? "",
    /the finding is open and closes only when a deployed scan passes/,
  );
  // Once the finding itself is verified, the report says so, and says what made it so.
  const closed = (
    await attemptStatuses(github, root, { ...checked.finding, state: "verified" })
  )[1];
  assert.equal(
    closed?.detail,
    "merged; a deployed scan has since passed and the finding is verified",
  );
  const words = (await attemptStatuses(github, root, checked.finding))
    .map((each) => `${each.verdict} ${each.detail}`)
    .join(" ");
  assert.doesNotMatch(words, /\b(done|fixed|verified|resolved)\b/);
});

test("the agent's three files are present, and its tools can read and edit but not run or fetch", () => {
  const dir = join(repoRoot, ".seam", "agents", "implement");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "tools.json"), "utf8")), {
    allowed: ["Read", "Edit", "Glob", "Grep"],
  });
  const schema = JSON.parse(readFileSync(join(dir, "output.schema.json"), "utf8"));
  assert.deepEqual(schema.properties.outcome.enum, ["changed", "out-of-reach", "cannot-fix"]);
  const prompt = readFileSync(join(dir, "prompt.md"), "utf8");
  for (const text of [
    "`editable`",
    "`.seam/`",
    "tokens file",
    "`out-of-reach`",
    "only a scan can say that",
  ]) {
    assert.ok(prompt.includes(text), text);
  }
});

test("a hidden attempt or edited attempt marker pauses publishing and status", async () => {
  for (const edit of [false, true]) {
    const root = fixtureRoot();
    const checked = checkChange(root, KEY, HEAD, change());
    assert.ok(checked.ok);
    const github = bot();
    await publishChange(github, root, HEAD, checked);
    github.close(101);
    const first = github.past[0];
    assert.ok(first);
    if (edit) first.body = first.body.replace("Seam-Attempt: 1", "Seam-Attempt: 2");
    else github.past.length = 0;
    await assert.rejects(publishChange(github, root, HEAD, checked), /Incomplete history/);
    await assert.rejects(attemptStatuses(github, root, checked.finding), /Incomplete history/);
    assert.equal(github.opened.length, 1);
    assert.equal(github.puts.length, 1);
  }
});

test("a missing earlier scan or a gap in attempt numbers cannot reset the limit", async () => {
  const root = fixtureRoot(["fail", "fail"]);
  const checked = checkChange(root, KEY, HEAD, change({ failedRun: runAt(1) }));
  assert.ok(checked.ok);
  const github = bot();
  github.past.push({
    number: 2,
    url: "https://example.test/pull/2",
    open: false,
    merged: false,
    headRef: "seam/implement-card",
    headSha: "abc",
    body: `Seam-Finding: ${KEY}\nSeam-Attempt: 2\nSeam-Since: ${runAt(0)}`,
  });
  await assert.rejects(publishChange(github, root, HEAD, checked), /attempt numbers/);
  const previous = github.past[0];
  assert.ok(previous);
  previous.body = previous.body.replace(runAt(0), runAt(9));
  await assert.rejects(publishChange(github, root, HEAD, checked), /cannot be reconstructed/);
  github.past.length = 0;
  writeFileSync(join(root, "seam-bundles", `${runAt(0)}.json`), "corrupt");
  await assert.rejects(publishChange(github, root, HEAD, checked), /scan .* cannot be verified/);
  assert.equal(github.opened.length, 0);
  assert.equal(github.puts.length, 0);
});

test("two clean runners cannot both reserve the first attempt", async () => {
  const github = bot();
  const publish = async () => {
    const root = fixtureRoot();
    const checked = checkChange(root, KEY, HEAD, change());
    assert.ok(checked.ok);
    return publishChange(github, root, HEAD, checked);
  };
  // Both readers see an empty history even after one writer succeeds.
  github.recentPullRequests = async () => [];
  await publish();
  await assert.rejects(publish(), /already exists/);
  assert.equal(github.opened.length, 1);
  assert.equal(github.puts.length, 1);
});

test("a documented attempt on another branch cannot affect streaks or consume a slot", async () => {
  const root = fixtureRoot();
  const checked = checkChange(root, KEY, HEAD, change());
  assert.ok(checked.ok);
  const github = bot();
  for (const i of [0, 9]) {
    github.past.push({
      number: i + 1,
      url: `https://example.test/pull/${i + 1}`,
      headRef: "docs",
      headSha: "abc",
      open: false,
      merged: false,
      body: `Seam-Finding: ${KEY}\nSeam-Attempt: 1\nSeam-Since: ${runAt(i)}`,
    });
  }
  assert.deepEqual(await attemptStatuses(github, root, checked.finding), []);
  const result = await publishChange(github, root, HEAD, checked);
  assert.equal(result.kind, "opened");
  if (result.kind === "opened") assert.equal(result.attempt, 1);
});
