import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readDecisions, rememberPublication, savePull } from "./decisions.ts";
import { createGitHubClient } from "./github.ts";

const sample = {
  number: 17,
  headSha: "first",
  body: "Make a smaller card.",
  author: { login: "designer", id: 41, bot: false },
  changedFiles: [".seam/contracts/card.json"],
  reviews: [
    {
      login: "owner",
      id: 42,
      bot: false,
      state: "APPROVED",
      commitId: "first",
      body: "The smaller card still fits.",
    },
  ],
};

test("repeated reads keep the original bytes and changes preserve earlier testimony", () => {
  const root = mkdtempSync(join(tmpdir(), "seam-decisions-"));
  const dir = join(root, "seam-decisions");
  assert.ok(savePull(root, sample));
  assert.equal(readFileSync(join(dir, ".gitignore"), "utf8"), "*\n");
  const [name] = readdirSync(dir).filter((file) => file.endsWith(".json"));
  assert.ok(name);
  const path = join(dir, name);
  const before = readFileSync(path, "utf8");
  assert.ok(savePull(root, sample));
  assert.ok(
    savePull(root, {
      ...sample,
      headSha: "next",
      author: { login: "ghost", bot: true },
      reviews: [],
    }),
  );
  assert.equal(readFileSync(path, "utf8"), before);
  const { records } = readDecisions(root);
  assert.equal(records.length, 2);
  const first = records.find(
    ({ evidence: e }) => e.kind === "pull" && e.head === "first",
  )?.evidence;
  assert.ok(first?.kind === "pull");
  assert.equal(first.author.id, 41);
  assert.equal(first.reviews[0]?.actor.id, 42);
  assert.equal(first.reviews[0]?.body, sample.reviews[0]?.body);
  writeFileSync(path, before.replace("APPROVED", "DISMISSED"));
  assert.equal(savePull(root, sample), false);
  assert.equal(readDecisions(root).unreadable, 1);
  assert.equal(readDecisions(root).records.length, 1);
});

test("a linked archive directory cannot redirect local evidence", () => {
  const root = mkdtempSync(join(tmpdir(), "seam-checkout-"));
  const other = mkdtempSync(join(tmpdir(), "seam-outside-"));
  symlinkSync(other, join(root, "seam-decisions"));
  assert.equal(savePull(root, sample), false);
  assert.deepEqual(readdirSync(other), []);
  assert.equal(readDecisions(root).unreadable, 1);
});

test("the GitHub creation receipt saves the proposal even if the PR immediately disappears", async () => {
  const root = mkdtempSync(join(tmpdir(), "seam-receipt-"));
  const client = createGitHubClient({
    owner: "o",
    repo: "r",
    fetch: async (_url, init) =>
      init?.method === "POST"
        ? Response.json({
            number: 9,
            user: { login: "helper", type: "Bot", id: 99 },
            head: { sha: "created-head" },
            html_url: "https://github.com/o/r/pull/9",
            title: "Explain the change",
            body: "Reason",
          })
        : new Response(null, { status: 404 }),
  });
  const pull = await client.openPullRequest({
    title: "Explain the change",
    body: "Reason",
    head: "test",
    base: "main",
  });
  await rememberPublication(root, client, pull, [".seam/contracts/card.json"], {
    contract: "card",
    baseRevision: 3,
    reason: "Reason",
    patch: [{ op: "replace", path: "/revision", value: 4 }],
  });
  const receipt = readDecisions(root).records[0]?.evidence;
  assert.ok(receipt?.kind === "pull");
  assert.equal(receipt.head, "created-head");
  assert.equal(receipt.source, "publication");
  assert.equal(receipt.author.kind, "automation");
  assert.equal(receipt.proposal?.baseRevision, 3);
});
