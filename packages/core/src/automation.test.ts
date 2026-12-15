import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { automationClient, automationHistory } from "./automation.ts";
import { savePull } from "./decisions.ts";
import { FakeGitHub } from "./github.ts";

const repo = { owner: "example", repo: "shop" };
const checkout = () => mkdtempSync(join(tmpdir(), "seam-history-"));

test("automation uses only the dedicated credential and verifies a pinned numeric ID", async () => {
  assert.equal(automationClient(repo, { GITHUB_TOKEN: "human" }), undefined);
  assert.equal(automationClient(repo, { SEAM_BOT_TOKEN: "   ", GH_TOKEN: "human" }), undefined);
  const as = (id: number | null) =>
    automationClient(
      repo,
      { SEAM_BOT_TOKEN: "machine", GITHUB_TOKEN: "human", SEAM_AUTOMATION_ID: "17" },
      async (url, options) => {
        assert.equal(String(url), "https://api.github.com/user");
        assert.equal(new Headers(options?.headers).get("authorization"), "Bearer machine");
        return Response.json({ id, login: "worker", type: "User" });
      },
    );
  const correct = as(17);
  assert.ok(correct);
  assert.equal((await correct.viewer()).login, "worker");
  for (const id of [null, 18]) {
    const wrong = as(id);
    assert.ok(wrong);
    await assert.rejects(wrong.viewer(), /verify the configured automation identity/);
  }
});

test("a fresh checkout detects missing Seam merges even without a local archive", async () => {
  const root = checkout();
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=Example", "-c", "user.email=user@example.test", ...args],
      { cwd: root, stdio: "ignore" },
    );
  git("init", "-b", "main");
  git("commit", "--allow-empty", "-m", "Initial");
  git("switch", "-c", "fix");
  git("commit", "--allow-empty", "-m", "Change");
  git("switch", "main");
  git("merge", "--no-ff", "fix", "-m", "Merge pull request #54 from example/seam/implement-card");
  const github = new FakeGitHub();
  await assert.rejects(automationHistory(github, root), /merge for #54/);
  github.past.push({
    number: 54,
    url: "https://example.test/pull/54",
    headSha: "head",
    open: false,
    merged: true,
    headRef: "seam/implement-card",
    body: "Seam-Finding: card/r/s/check\nSeam-Attempt: 1\nSeam-Since: 20261214T220000000Z-hosted-5a5a5a5",
  });
  assert.equal((await automationHistory(github, root)).length, 1);
  const renamed = github.past[0];
  assert.ok(renamed);
  renamed.headRef = "topic";
  renamed.body = "";
  await assert.rejects(automationHistory(github, root), /implementation branch/);
  const shallow = checkout();
  git("clone", "--depth=1", `file://${root}`, shallow);
  await assert.rejects(automationHistory(github, shallow), /full Git checkout/);
});

test("missing attempt trailers, unreadable records and truncated API entries pause writes", async () => {
  const root = checkout();
  const github = new FakeGitHub();
  github.past.push({
    number: 54,
    url: "https://example.test/pull/54",
    headRef: "seam/implement-card",
    headSha: "head",
    open: false,
    merged: false,
    body: "",
  });
  await assert.rejects(automationHistory(github, root), /invalid attempt metadata/);
  const malformed = automationClient(repo, { SEAM_BOT_TOKEN: "machine" }, async () =>
    Response.json([{ number: 7 }]),
  );
  assert.ok(malformed);
  await assert.rejects(automationHistory(malformed, root), /unreadable pull request/);
  mkdirSync(join(root, "seam-decisions"));
  writeFileSync(join(root, "seam-decisions", "broken.json"), "{");
  await assert.rejects(automationHistory(github, root), /unreadable/);
});

test("a truncated GitHub record cannot conceal an implementation with deleted trailers", async () => {
  const valid = {
    number: 54,
    html_url: "https://example.test/pull/54",
    state: "closed",
    merged_at: null,
    body: null,
    head: { sha: "abc", ref: "docs" },
  };
  for (const item of [
    ...[undefined, null, "", "   "].map((ref) => ({ ...valid, head: { sha: "abc", ref } })),
    { ...valid, merged_at: undefined },
  ]) {
    const client = automationClient(repo, { SEAM_BOT_TOKEN: "machine" }, async () =>
      Response.json([item]),
    );
    assert.ok(client);
    await assert.rejects(automationHistory(client, checkout()), /unreadable pull request/);
  }
});

test("examples in ordinary pull descriptions cannot pause unrelated automation", async () => {
  const github = new FakeGitHub();
  github.past.push({
    number: 12,
    url: "https://example.test/pull/12",
    headRef: "docs",
    headSha: "abc",
    open: false,
    merged: false,
    body: "Example\n```\nSeam-Attempt: example\nSeam-Since: placeholder\n```",
  });
  const root = checkout();
  const example = github.past[0];
  assert.ok(example);
  assert.ok(
    savePull(root, {
      ...example,
      author: { login: "writer", bot: false },
      changedFiles: ["guide.md"],
      reviews: [],
    }),
  );
  assert.equal((await automationHistory(github, root)).length, 1);
  example.body = "Updated example";
  assert.equal((await automationHistory(github, root)).length, 1);
});
