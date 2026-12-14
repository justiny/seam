import assert from "node:assert/strict";
import { test } from "node:test";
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
