import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type Contract, loadContract, validateContract } from "./contract.ts";
import { formatSigned } from "./format.ts";
import { FakeGitHub, unreachableGitHub } from "./github.ts";
import { loadProposal, saveProposal } from "./proposal.ts";
import { decline, publishDraft, publishProposal, ReviewError, readReview, sign } from "./review.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const PATH = ".seam/contracts/plan-card.json";
const HEAD = "h".repeat(40);

const pilot = loadContract(join(repoRoot, PATH));
assert.ok(pilot.ok);
/** The base contract, with a different person owning each group. */
const base: Contract = {
  ...pilot.contract,
  owners: { appearance: ["ana"], behavior: ["ben"], accessibility: ["cy"] },
};
const MAX = base.requirements.findIndex((r) => r.id === "features-max");
const LIMIT = base.requirements.flatMap((r) => (r.kind === "max-count" ? [r.max] : []))[0] ?? 0;

/** The head contract: the feature limit raised, one revision on. */
function head(): Contract {
  return {
    ...base,
    revision: base.revision + 1,
    requirements: base.requirements.map((r) => (r.kind === "max-count" ? { ...r, max: 8 } : r)),
  };
}

/** A GitHub with pull request 7, opened by dev, changing the contract. */
function github(viewer = "ana"): FakeGitHub {
  const fake = new FakeGitHub([]);
  fake.viewerPerson = { login: viewer, bot: false };
  fake.files.set(`main:${PATH}`, formatSigned(base));
  fake.files.set(`${HEAD}:${PATH}`, formatSigned(head()));
  fake.details.set(7, {
    number: 7,
    title: "Raise the feature limit",
    url: "https://example.test/pull/7",
    author: { login: "dev", bot: false },
    headSha: HEAD,
    changedFiles: [PATH, "examples/checkout/src/main.ts"],
    reviews: [],
    open: true,
  });
  fake.commitChecks.set(HEAD, [{ name: "seam/contract", state: "success" }]);
  return fake;
}

const refused = (code: string, status: number) => (error: unknown) =>
  error instanceof ReviewError && error.code === code && error.status === status;

test("a review shows the diff by requirement, the base revision, the checks and each group", async () => {
  const review = await readReview(github(), 7);
  assert.equal(review.title, "Raise the feature limit");
  assert.equal(review.base, "main");
  assert.deepEqual(review.signedFiles, [PATH]);
  const [file] = review.contracts;
  assert.equal(file?.path, PATH);
  assert.equal(file?.diff.baseRevision, base.revision);
  assert.equal(file?.diff.headRevision, base.revision + 1);
  assert.deepEqual(
    file?.diff.requirements.map((r) => [r.id, r.change, r.fields]),
    [["features-max", "changed", ["max"]]],
  );
  assert.deepEqual(file?.errors, []);
  assert.deepEqual(review.checks, [{ name: "seam/contract", state: "success" }]);
  assert.equal(review.signatures.satisfied, false);
  assert.deepEqual(
    review.groups.map((g) => [g.group, g.owners, g.signedBy, g.missing]),
    [
      ["appearance", ["ana"], [], true],
      ["behavior", ["ben"], [], true],
      ["accessibility", ["cy"], [], true],
    ],
  );
  assert.deepEqual(review.viewer, { login: "ana", bot: false });
  assert.deepEqual(review.canSign, { allowed: true, groups: ["appearance"] });
});

test("the owners come from the default branch, not from the pull request", async () => {
  const fake = github("mallory");
  // The pull request makes mallory an owner. That must not let mallory sign it (INV-9).
  fake.files.set(
    `${HEAD}:${PATH}`,
    formatSigned({
      ...head(),
      owners: { appearance: ["mallory"], behavior: ["mallory"], accessibility: ["mallory"] },
    }),
  );
  const review = await readReview(fake, 7);
  assert.deepEqual(review.contracts[0]?.diff.otherFields, ["owners"]);
  assert.equal(review.canSign.allowed, false);
  assert.match(
    review.canSign.allowed ? "" : review.canSign.reason,
    /^mallory is not an owner here\./,
  );
  await assert.rejects(sign(fake, 7, HEAD), refused("review/not-allowed", 403));
  assert.deepEqual(fake.posted, []);
});

test("a contract or owners file that is not valid on the default branch stops the review", async () => {
  // Left out, its files would fall to other owners and could read as signed. The CLI refuses
  // the same way.
  const contract = github();
  contract.files.set(`main:${PATH}`, "{}");
  await assert.rejects(
    readReview(contract, 7),
    /^Error: Cannot decide signatures: \.seam\/contracts\/plan-card\.json is not valid on the base branch\.$/,
  );
  const owners = github();
  owners.files.set("main:.seam/owners.json", "{}");
  await assert.rejects(
    readReview(owners, 7),
    /\.seam\/owners\.json is not valid on the base branch/,
  );
});

test("signing posts an approving review on the head commit, and the group then reads signed", async () => {
  const fake = github("ana");
  const after = await sign(fake, 7, HEAD);
  assert.deepEqual(fake.posted, [{ number: 7, review: { commitId: HEAD, event: "APPROVE" } }]);
  assert.deepEqual(
    after.groups.map((g) => [g.group, g.signedBy, g.missing]),
    [
      ["appearance", ["ana"], false],
      ["behavior", [], true],
      ["accessibility", [], true],
    ],
  );
  assert.equal(after.signatures.satisfied, false);

  fake.viewerPerson = { login: "ben", bot: false };
  await sign(fake, 7, HEAD);
  fake.viewerPerson = { login: "cy", bot: false };
  const done = await sign(fake, 7, HEAD);
  // Every group has signed, so the policy CI runs is satisfied.
  assert.equal(done.signatures.satisfied, true);
  assert.deepEqual(done.signatures.missingGroups, []);
});

test("declining posts a review requesting changes with the reason, and withdraws a signature", async () => {
  const fake = github("ana");
  await sign(fake, 7, HEAD);
  const after = await decline(fake, 7, HEAD, "  Eight breaks the phone layout.  ");
  assert.deepEqual(fake.posted[1], {
    number: 7,
    review: { commitId: HEAD, event: "REQUEST_CHANGES", body: "Eight breaks the phone layout." },
  });
  assert.deepEqual(after.groups[0]?.signedBy, []);
  await assert.rejects(decline(fake, 7, HEAD, "   "), refused("review/no-reason", 422));
});

test("nobody signs a commit they did not look at, a closed pull request, or their own", async () => {
  const moved = github("ana");
  await assert.rejects(sign(moved, 7, "0".repeat(40)), refused("review/moved", 409));

  const closed = github("ana");
  const detail = closed.details.get(7);
  assert.ok(detail);
  detail.open = false;
  await assert.rejects(sign(closed, 7, HEAD), refused("review/closed", 409));

  const own = github("dev");
  const review = await readReview(own, 7);
  assert.match(
    review.canSign.allowed ? "" : review.canSign.reason,
    /^dev opened this pull request\./,
  );
  await assert.rejects(decline(own, 7, HEAD, "no"), refused("review/not-allowed", 403));

  const bot = github("seam-bot");
  bot.viewerPerson = { login: "ana", bot: true };
  await assert.rejects(sign(bot, 7, HEAD), refused("review/not-allowed", 403));
  for (const fake of [moved, closed, own, bot]) assert.deepEqual(fake.posted, []);
});

test("without a token the review still reads, and signing is refused with the reason", async () => {
  const fake = github();
  fake.viewer = () => Promise.reject(new Error("GitHub answered HTTP 401"));
  fake.checks = () => Promise.reject(new Error("GitHub answered HTTP 503"));
  const review = await readReview(fake, 7);
  assert.equal(review.viewer, null);
  assert.equal(review.checks, null);
  assert.match(review.canSign.allowed ? "" : review.canSign.reason, /Signing needs a token/);
  await assert.rejects(readReview(unreachableGitHub("GitHub answered HTTP 503"), 7), /HTTP 503/);
});

test("a head contract that is not valid is shown with its errors", async () => {
  const fake = github();
  fake.files.set(
    `${HEAD}:${PATH}`,
    formatSigned({ ...head(), requirements: [{ id: "x", kind: "nope" }] }),
  );
  const [file] = (await readReview(fake, 7)).contracts;
  assert.ok((file?.errors.length ?? 0) > 0);
  assert.ok((file?.diff.requirements.length ?? 0) > 1);
});

/** A root with the signed files and one saved proposal that raises the feature limit. */
function rootWithProposal(): { root: string; id: string } {
  const root = mkdtempSync(join(tmpdir(), "seam-review-"));
  for (const path of [".seam", "tokens", "examples/checkout/src/components"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
  const saved = saveProposal(root, {
    contract: "plan-card",
    baseRevision: base.revision,
    reason: "Team plans list eight features.\nThe phone layout has room.",
    patch: [
      { op: "test", path: `/requirements/${MAX}/id`, value: "features-max" },
      { op: "replace", path: `/requirements/${MAX}/max`, value: 8 },
      { op: "replace", path: "/revision", value: base.revision + 1 },
    ],
  });
  return { root, id: saved.id };
}

test("publishing makes a branch, one commit to the contract file, and a pull request", async () => {
  const { root, id } = rootWithProposal();
  const fake = new FakeGitHub([]);
  const signed = readFileSync(join(repoRoot, PATH), "utf8");
  fake.files.set(`main:${PATH}`, signed);

  const published = await publishProposal(fake, root, id);
  assert.deepEqual(published.pullRequest, { number: 101, url: "https://example.test/pull/101" });
  assert.equal(fake.branches.get(`seam/proposal-${id}`), "base-sha");
  assert.equal(fake.puts.length, 1);
  const [put] = fake.puts;
  assert.equal(put?.path, PATH);
  assert.equal(put?.branch, `seam/proposal-${id}`);
  assert.equal(put?.sha, `blob-main-${PATH}`);
  assert.equal(put?.message, "Propose: Team plans list eight features.");
  // The committed file is a valid contract, one revision on, in the repo's own layout.
  const committed = validateContract(JSON.parse(put?.text ?? ""));
  assert.ok(committed.ok);
  assert.equal(committed.contract.revision, base.revision + 1);
  assert.equal(put?.text, formatSigned(JSON.parse(put?.text ?? "")));
  assert.equal(
    put?.text
      .replace(`"max": 8`, `"max": ${LIMIT}`)
      .replace(`"revision": ${base.revision + 1}`, `"revision": ${base.revision}`),
    signed,
  );
  assert.deepEqual(fake.opened, [
    {
      title: "Propose: Team plans list eight features.",
      head: `seam/proposal-${id}`,
      base: "main",
      body: `Team plans list eight features.\nThe phone layout has room.\n\nChanges contract \`plan-card\` from revision ${base.revision} to ${base.revision + 1}.\n\nProposal \`${id}\`, drafted in Seam.`,
    },
  ]);

  // The saved file remembers the pull request, and a second publish opens nothing new.
  assert.deepEqual(loadProposal(root, id)?.pullRequest, published.pullRequest);
  assert.deepEqual((await publishProposal(fake, root, id)).pullRequest, published.pullRequest);
  assert.equal(fake.opened.length, 1);
  // Nothing signed changed on this machine (INV-2).
  assert.equal(readFileSync(join(root, PATH), "utf8"), signed);
});

test("a proposal is checked again against the default branch before anything is written", async () => {
  const { root, id } = rootWithProposal();
  const wrote = (fake: FakeGitHub) => [fake.puts.length, fake.opened.length, fake.branches.size];

  const moved = new FakeGitHub([]);
  moved.files.set(`main:${PATH}`, formatSigned({ ...pilot.contract, revision: base.revision + 1 }));
  await assert.rejects(publishProposal(moved, root, id), refused("proposal/stale-base", 409));
  assert.deepEqual(wrote(moved), [0, 0, 1]);

  // The base has the same revision but its requirements are in another order.
  const reordered = new FakeGitHub([]);
  reordered.files.set(
    `main:${PATH}`,
    formatSigned({ ...pilot.contract, requirements: [...pilot.contract.requirements].reverse() }),
  );
  await assert.rejects(publishProposal(reordered, root, id), refused("proposal/refused", 422));
  assert.deepEqual(wrote(reordered), [0, 0, 1]);

  const missing = new FakeGitHub([]);
  await assert.rejects(
    publishProposal(missing, root, id),
    refused("proposal/unknown-contract", 409),
  );
  await assert.rejects(publishProposal(missing, root, "nope"), refused("proposal/unknown", 404));
  await assert.rejects(
    publishProposal(missing, root, "../.seam/owners"),
    refused("proposal/unknown", 404),
  );
});

test("an agent's draft is published by a bot, once per finding, and never by an owner", async () => {
  const { root, id } = rootWithProposal();
  const proposal = loadProposal(root, id);
  assert.ok(proposal);
  const key = "plan-card/features-max/checkout-long-list/max-count";
  const signed = readFileSync(join(repoRoot, PATH), "utf8");
  const bot = new FakeGitHub([]);
  bot.viewerPerson = { login: "seam-bot", bot: true };
  bot.files.set(
    "main:.seam/owners.json",
    readFileSync(join(repoRoot, ".seam/owners.json"), "utf8"),
  );
  bot.files.set(`main:${PATH}`, signed);

  const now = new Date("2026-12-14T10:00:00.000Z");
  const first = await publishDraft(bot, root, proposal, key, { now });
  assert.deepEqual(first, {
    pullRequest: { number: 101, url: "https://example.test/pull/101" },
    reused: false,
  });
  assert.equal(bot.opened[0]?.head, `seam/draft-plan-card-r${base.revision}-20261214T100000000Z`);
  assert.match(bot.opened[0]?.body ?? "", new RegExp(`\nSeam-Finding: ${key}$`));
  assert.deepEqual(await publishDraft(bot, root, proposal, key, { now }), {
    ...first,
    reused: true,
  });
  assert.equal(bot.opened.length, 1);

  // Case does not hide an owner.
  const owner = new FakeGitHub([]);
  owner.viewerPerson = { login: "JustinY", bot: false };
  owner.files.set(`main:${PATH}`, signed);
  await assert.rejects(
    publishDraft(owner, root, proposal),
    refused("proposal/author-is-owner", 403),
  );
  assert.deepEqual([owner.opened.length, owner.puts.length], [0, 0]);
});

test("drafts require a listed agent and live history, even if the token belongs to a non-owner", async () => {
  const { root, id } = rootWithProposal();
  const proposal = loadProposal(root, id);
  assert.ok(proposal);
  const github = new FakeGitHub();
  github.viewerPerson = { login: "outsider", bot: true };
  github.files.set(`main:${PATH}`, readFileSync(join(repoRoot, PATH), "utf8"));
  github.files.set(
    "main:.seam/owners.json",
    readFileSync(join(repoRoot, ".seam/owners.json"), "utf8"),
  );
  await assert.rejects(
    publishDraft(github, root, proposal),
    refused("proposal/unlisted-agent", 403),
  );
  github.viewerPerson = { login: "seam-bot", bot: false };
  github.recentPullRequests = async () => {
    throw new Error("history unavailable");
  };
  await assert.rejects(publishDraft(github, root, proposal), /history unavailable/);
  assert.deepEqual([...github.branches.keys()], ["main"]);
  assert.equal(github.opened.length, 0);
});
