import assert from "node:assert/strict";
import { test } from "node:test";
import { zipOf } from "./fixtures/zip-of.ts";
import { createGitHubClient, FakeGitHub } from "./github.ts";

function fakeFetch(status: number, body: unknown, seen: { url: string; headers: Headers }[] = []) {
  const impl: typeof fetch = async (input, init) => {
    seen.push({ url: String(input), headers: new Headers(init?.headers) });
    return new Response(JSON.stringify(body), { status });
  };
  return { impl, seen };
}

test("the client asks GitHub for the repo's open pull requests", async () => {
  const { impl, seen } = fakeFetch(200, [
    { number: 7, html_url: "https://github.com/o/r/pull/7", body: "Seam-Finding: a/b/c/d" },
    { number: 8, html_url: "https://github.com/o/r/pull/8", body: null },
    { nonsense: true },
  ]);
  const client = createGitHubClient({ owner: "o", repo: "r", token: "t0ken", fetch: impl });
  assert.deepEqual(await client.openPullRequests(), [
    { number: 7, url: "https://github.com/o/r/pull/7", body: "Seam-Finding: a/b/c/d" },
    { number: 8, url: "https://github.com/o/r/pull/8", body: "" },
  ]);
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.url, "https://api.github.com/repos/o/r/pulls?state=open&per_page=100");
  assert.equal(seen[0]?.headers.get("authorization"), "Bearer t0ken");
});

test("without a token no authorization header is sent", async () => {
  const { impl, seen } = fakeFetch(200, []);
  await createGitHubClient({ owner: "o", repo: "r", fetch: impl }).openPullRequests();
  assert.equal(seen[0]?.headers.has("authorization"), false);
});

test("an error status or an unexpected body is thrown, not swallowed", async () => {
  const forbidden = createGitHubClient({ owner: "o", repo: "r", fetch: fakeFetch(403, {}).impl });
  await assert.rejects(forbidden.openPullRequests(), /HTTP 403/);
  const odd = createGitHubClient({ owner: "o", repo: "r", fetch: fakeFetch(200, {}).impl });
  await assert.rejects(odd.openPullRequests(), /did not return a list/);
});

test("the fake answers from its list", async () => {
  const pull = { number: 1, url: "u", body: "" };
  assert.deepEqual(await new FakeGitHub([pull]).openPullRequests(), [pull]);
  assert.deepEqual(await new FakeGitHub().openPullRequests(), []);
});

// P10: what the signatures policy needs.

function routedFetch(routes: Record<string, unknown>) {
  const seen: { url: string; method: string; body: string }[] = [];
  const impl: typeof fetch = async (input, init) => {
    const url = String(input).replace("https://api.github.com/repos/o/r", "");
    seen.push({ url, method: init?.method ?? "GET", body: String(init?.body ?? "") });
    const body = routes[url];
    return new Response(JSON.stringify(body ?? {}), { status: body === undefined ? 404 : 200 });
  };
  return { impl, seen };
}

test("a pull request with more files than GitHub lists is refused, not read in part", async () => {
  const page = Array.from({ length: 100 }, (_, index) => ({ filename: `a/${index}.css` }));
  const impl: typeof fetch = async (input) => {
    const url = String(input);
    const body = url.includes("/files?")
      ? page
      : { user: { login: "dev", type: "User" }, head: { sha: "abc" }, state: "open" };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const client = createGitHubClient({ owner: "o", repo: "r", fetch: impl });
  await assert.rejects(client.pullRequest(7), /lists at most 3000 files/);
});

test("the client reads a pull request's author, head, files and reviews", async () => {
  const { impl } = routedFetch({
    "/pulls/7": {
      user: { login: "dev", type: "User" },
      head: { sha: "abc" },
      base: { ref: "main" },
      state: "open",
      title: "Raise the limit",
      body: "Use the full list.",
      html_url: "https://github.com/o/r/pull/7",
    },
    "/pulls/7/files?per_page=100&page=1": [
      { filename: ".seam/contracts/card.json" },
      { filename: "new.css", previous_filename: ".seam/old.json" },
    ],
    "/pulls/7/reviews?per_page=100&page=1": [
      {
        id: 123,
        body: "Looks good",
        user: { login: "ana", type: "User", id: 42 },
        state: "APPROVED",
        commit_id: "abc",
      },
      { user: { login: "helper[bot]", type: "Bot" }, state: "APPROVED", commit_id: "abc" },
      { user: null, state: "COMMENTED", commit_id: null },
    ],
  });
  const client = createGitHubClient({ owner: "o", repo: "r", fetch: impl });
  assert.deepEqual(await client.pullRequest(7), {
    number: 7,
    author: { login: "dev", bot: false },
    headSha: "abc",
    title: "Raise the limit",
    body: "Use the full list.",
    url: "https://github.com/o/r/pull/7",
    baseRef: "main",
    open: true,
    // A rename lists both names, so moving a file out of .seam/ still counts as a change there.
    changedFiles: [".seam/contracts/card.json", "new.css", ".seam/old.json"],
    reviews: [
      {
        login: "ana",
        id: 42,
        reviewId: 123,
        body: "Looks good",
        bot: false,
        state: "APPROVED",
        commitId: "abc",
      },
      { login: "helper[bot]", bot: true, state: "APPROVED", commitId: "abc" },
      { login: "ghost", bot: true, state: "COMMENTED", commitId: null },
    ],
  });
});

test("implementation history includes attempts older than the first page", async () => {
  const path = "/pulls?state=all&sort=created&direction=desc&per_page=100&page=";
  const item = (number: number) => ({
    number,
    html_url: `https://example.test/pull/${number}`,
    head: { sha: "abc", ref: "topic" },
    merged_at: null,
    body: null,
    state: "open",
  });
  const { impl } = routedFetch({
    [`${path}1`]: Array.from({ length: 100 }, (_, i) => item(101 - i)),
    [`${path}2`]: [item(1)],
  });
  const client = createGitHubClient({ owner: "o", repo: "r", fetch: impl });
  const pulls = await client.recentPullRequests();
  assert.equal(pulls.length, 101);
  assert.equal(pulls.at(-1)?.number, 1);
});

test("the client reads every page of files", async () => {
  const page = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ filename: `f${from + i}` }));
  const { impl } = routedFetch({
    "/pulls/7": { user: { login: "dev", type: "User" }, head: { sha: "abc" } },
    "/pulls/7/files?per_page=100&page=1": page(0, 100),
    "/pulls/7/files?per_page=100&page=2": page(100, 3),
    "/pulls/7/reviews?per_page=100&page=1": [],
  });
  const detail = await createGitHubClient({ owner: "o", repo: "r", fetch: impl }).pullRequest(7);
  assert.equal(detail.changedFiles.length, 103);
});

test("the client sets a commit status, with a description GitHub will accept", async () => {
  const { impl, seen } = routedFetch({ "/statuses/abc": {} });
  const client = createGitHubClient({ owner: "o", repo: "r", token: "t", fetch: impl });
  await client.setStatus("abc", {
    state: "failure",
    context: "seam/signatures",
    description: "x".repeat(200),
  });
  assert.deepEqual([seen[0]?.url, seen[0]?.method], ["/statuses/abc", "POST"]);
  const sent = JSON.parse(seen[0]?.body ?? "{}");
  assert.deepEqual(
    [sent.state, sent.context, sent.description.length],
    ["failure", "seam/signatures", 140],
  );
  await assert.rejects(
    client.setStatus("nope", { state: "success", context: "c", description: "d" }),
    /HTTP 404/,
  );
});

test("the fake records statuses and answers pull requests from its map", async () => {
  const fake = new FakeGitHub();
  await assert.rejects(fake.pullRequest(1), /no pull request #1/);
  await fake.setStatus("abc", { state: "success", context: "c", description: "d" });
  assert.equal(fake.statuses.length, 1);
});

/** A fetch that answers by method and path, and records each request. */
function routed(routes: Record<string, { status?: number; body: unknown }>) {
  const seen: { method: string; url: string; body: unknown }[] = [];
  const impl: typeof fetch = async (input, init) => {
    const method = init?.method ?? "GET";
    const url = String(input).replace("https://api.github.com", "");
    seen.push({
      method,
      url,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    const route = routes[`${method} ${url}`];
    if (route === undefined)
      return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    return new Response(JSON.stringify(route.body), { status: route.status ?? 200 });
  };
  return { impl, seen };
}

test("the client reads who the token belongs to, a file, a folder and the checks on a commit", async () => {
  const { impl } = routed({
    "GET /user": { body: { login: "ana", type: "User" } },
    "GET /repos/o/r/contents/.seam/contracts/plan-card.json?ref=main": {
      body: {
        type: "file",
        encoding: "base64",
        sha: "blob1",
        content: Buffer.from('{"id":"é"}').toString("base64"),
      },
    },
    "GET /repos/o/r/contents/.seam/contracts?ref=main": {
      body: [
        { type: "file", path: ".seam/contracts/plan-card.json" },
        { type: "dir", path: ".seam/contracts/old" },
      ],
    },
    "GET /repos/o/r/commits/abc/check-runs?per_page=100": {
      body: {
        check_runs: [
          {
            name: "seam/scan",
            status: "completed",
            conclusion: "failure",
            html_url: "https://x.test/1",
          },
          { name: "check", status: "in_progress", conclusion: null, html_url: null },
          { name: "relay", status: "completed", conclusion: "skipped" },
        ],
      },
    },
    "GET /repos/o/r/commits/abc/status?per_page=100": {
      body: { statuses: [{ context: "seam/signatures", state: "success", target_url: null }] },
    },
  });
  const client = createGitHubClient({ owner: "o", repo: "r", token: "t0ken", fetch: impl });
  assert.deepEqual(await client.viewer(), { login: "ana", bot: false });
  assert.deepEqual(await client.fileAt(".seam/contracts/plan-card.json", "main"), {
    text: '{"id":"é"}',
    sha: "blob1",
  });
  assert.equal(await client.fileAt(".seam/contracts/none.json", "main"), undefined);
  assert.deepEqual(await client.filesAt(".seam/contracts", "main"), [
    ".seam/contracts/plan-card.json",
  ]);
  assert.deepEqual(await client.filesAt(".seam/none", "main"), []);
  assert.deepEqual(await client.checks("abc"), [
    { name: "check", state: "pending" },
    { name: "relay", state: "neutral" },
    { name: "seam/scan", state: "failure", url: "https://x.test/1" },
    { name: "seam/signatures", state: "success" },
  ]);
});

test("the client posts a review, and publishes with a branch, a file and a pull request", async () => {
  const { impl, seen } = routed({
    "POST /repos/o/r/pulls/7/reviews": { body: { id: 1 } },
    "GET /repos/o/r": { body: { default_branch: "main" } },
    "GET /repos/o/r/git/ref/heads/main": { body: { object: { sha: "basesha" } } },
    "POST /repos/o/r/git/refs": { status: 201, body: {} },
    "PUT /repos/o/r/contents/.seam/contracts/plan-card.json": { status: 200, body: {} },
    "POST /repos/o/r/issues/9/labels": { body: [] },
    "POST /repos/o/r/pulls": {
      status: 201,
      body: { number: 9, html_url: "https://github.com/o/r/pull/9", body: "why", title: "Propose" },
    },
  });
  const client = createGitHubClient({ owner: "o", repo: "r", token: "t0ken", fetch: impl });
  await client.review(7, { commitId: "abc", event: "APPROVE" });
  await client.review(7, { commitId: "abc", event: "REQUEST_CHANGES", body: "no" });
  assert.equal(await client.defaultBranch(), "main");
  assert.equal(await client.branchHead("main"), "basesha");
  await client.createBranch("seam/proposal-x", "basesha");
  await client.putFile({
    path: ".seam/contracts/plan-card.json",
    branch: "seam/proposal-x",
    text: "{}\n",
    sha: "blob1",
    message: "Propose",
  });
  assert.deepEqual(
    await client.openPullRequest({
      title: "Propose",
      head: "seam/proposal-x",
      base: "main",
      body: "why",
    }),
    { number: 9, url: "https://github.com/o/r/pull/9", body: "why", title: "Propose" },
  );
  await client.addLabels(9, ["seam-proposal"]);
  assert.deepEqual(
    seen.filter((request) => request.method !== "GET").map((request) => request.body),
    [
      { commit_id: "abc", event: "APPROVE" },
      { commit_id: "abc", event: "REQUEST_CHANGES", body: "no" },
      { ref: "refs/heads/seam/proposal-x", sha: "basesha" },
      {
        message: "Propose",
        content: Buffer.from("{}\n").toString("base64"),
        sha: "blob1",
        branch: "seam/proposal-x",
      },
      { title: "Propose", head: "seam/proposal-x", base: "main", body: "why" },
      { labels: ["seam-proposal"] },
    ],
  );
});

test("a refused write carries GitHub's own reason", async () => {
  const { impl } = routed({
    "POST /repos/o/r/pulls/7/reviews": {
      status: 422,
      body: { message: "Can not approve your own pull request" },
    },
  });
  const client = createGitHubClient({ owner: "o", repo: "r", fetch: impl });
  await assert.rejects(
    client.review(7, { commitId: "abc", event: "APPROVE" }),
    /HTTP 422: Can not approve your own pull request/,
  );
});

test("the client reads the bundle a pull request's scan uploaded, from that workflow only", async () => {
  const sha = "c".repeat(40);
  const bundle = { run: "20261215T010000000Z-hosted-ccccccc", observations: [] };
  const zip = zipOf([
    { name: "20261215T010000000Z-hosted-ccccccc.json", text: JSON.stringify(bundle) },
    { name: "20261215T010000000Z-hosted-ccccccc/shot.json", text: "{}" },
  ]);
  const runs = (path: string) => ({
    workflow_runs: [
      // Another workflow's run for the same commit is never the scan.
      { id: 1, path: ".github/workflows/check.yml", head_sha: sha, status: "completed" },
      { id: 2, path, head_sha: sha, status: "completed" },
    ],
  });
  const fetchFor = (path: string, artifacts: unknown[]): typeof fetch => {
    return async (input) => {
      const url = String(input).replace("https://api.github.com/repos/o/r", "");
      if (url.startsWith("/actions/runs?head_sha=")) return Response.json(runs(path));
      if (url === "/actions/runs/2/artifacts?per_page=100") return Response.json({ artifacts });
      if (url === "/actions/artifacts/9/zip") return new Response(new Uint8Array(zip));
      return new Response("{}", { status: 404 });
    };
  };
  const artifact = { id: 9, name: "seam-bundle", expired: false };
  const read = (path: string, artifacts: unknown[]) =>
    createGitHubClient({ owner: "o", repo: "r", fetch: fetchFor(path, artifacts) }).pullRequestScan(
      sha,
    );
  assert.deepEqual(await read(".github/workflows/seam-pr.yml", [artifact]), bundle);
  assert.equal(await read(".github/workflows/other.yml", [artifact]), undefined);
  assert.equal(
    await read(".github/workflows/seam-pr.yml", [{ ...artifact, expired: true }]),
    undefined,
  );
  assert.equal(
    await read(".github/workflows/seam-pr.yml", [{ ...artifact, name: "else" }]),
    undefined,
  );
});

test("the client merges at one commit, and reports a refusal with GitHub's reason", async () => {
  const { impl, seen } = routed({
    "PUT /repos/o/r/pulls/7/merge": { body: { sha: "m".repeat(40), merged: true, message: "ok" } },
    "PUT /repos/o/r/pulls/8/merge": { status: 409, body: { message: "Head branch was modified" } },
  });
  const client = createGitHubClient({ owner: "o", repo: "r", token: "t", fetch: impl });
  const merge = { sha: "h".repeat(40), title: "Merge", message: "Seam-Rule: token-swap" };
  assert.deepEqual(await client.merge(7, merge), { sha: "m".repeat(40) });
  assert.deepEqual(seen[0]?.body, {
    sha: "h".repeat(40),
    merge_method: "merge",
    commit_title: "Merge",
    commit_message: "Seam-Rule: token-swap",
  });
  await assert.rejects(client.merge(8, merge), /HTTP 409: Head branch was modified/);
});
