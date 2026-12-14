import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request as httpRequest, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { type Bundle, FakeGitHub, type GitHubPort, rebuildIndex } from "@seam/core";
import { type SignedChange, startServer } from "./index.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const RUN_1 = "20261213T224510121Z-hosted-4f2c1a0";
const RUN_2 = "20261214T224510122Z-hosted-5a5a5a5";
const KEY = "plan-card/padding-rendered/checkout-default/style-equals-token";

function bundle(run: string, build: string, outcome: "pass" | "fail"): Bundle {
  return {
    run,
    runner: "hosted",
    scanner: "0.1.0",
    inputs: {
      target: "https://example.test",
      build,
      contracts: [{ id: "plan-card", revision: 4, commit: build, tokens: "7cb1cdf156c3" }],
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
        observed: outcome === "pass" ? "24px" : "20px",
        outcome,
      },
    ],
  };
}

/** A repo root with the real signed files and, unless told otherwise, two indexed scans. */
function fixtureRoot(indexed = true): string {
  const root = mkdtempSync(join(tmpdir(), "seam-server-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  if (indexed) {
    mkdirSync(join(root, "seam-bundles"));
    for (const b of [
      bundle(RUN_1, "4f2c1a0".padEnd(40, "0"), "fail"),
      bundle(RUN_2, "5a5a5a5".padEnd(40, "0"), "fail"),
    ]) {
      writeFileSync(join(root, "seam-bundles", `${b.run}.json`), JSON.stringify(b));
    }
    assert.equal(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok, true);
  }
  return root;
}

const changes: SignedChange[] = [
  {
    commit: "c".repeat(40),
    time: "2026-12-13T10:00:00.000Z",
    author: "Example Person",
    subject: "Raise the feature limit",
    files: [".seam/contracts/plan-card.json"],
  },
];

function github(): FakeGitHub {
  const pull = { number: 7, url: "https://example.test/pull/7", body: `Seam-Finding: ${KEY}` };
  const fake = new FakeGitHub([pull]);
  fake.commitPulls.set("c".repeat(40), [pull]);
  fake.details.set(7, {
    number: 7,
    author: { login: "dev", bot: false },
    headSha: "c".repeat(40),
    changedFiles: [".seam/contracts/plan-card.json"],
    reviews: [
      {
        login: "ana",
        bot: false,
        state: "APPROVED",
        commitId: "c".repeat(40),
        submittedAt: "2026-12-13T11:00:00Z",
      },
    ],
  });
  return fake;
}

const servers: Server[] = [];
async function serve(root: string, port?: GitHubPort, uiDir?: string): Promise<string> {
  const started = await startServer({
    root,
    port: 0,
    signedChanges: () => changes,
    ...(port === undefined ? {} : { github: port }),
    ...(uiDir === undefined ? {} : { uiDir }),
  });
  servers.push(started.server);
  return started.url;
}
after(() => {
  for (const server of servers) server.close();
});

interface Reply {
  status: number;
  body: Record<string, unknown>;
}
async function get(base: string, path: string): Promise<Reply> {
  const response = await fetch(`${base}${path}`);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

const at = (value: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>(
    (current, key) =>
      typeof current === "object" && current !== null
        ? (current as Record<string | number, unknown>)[key]
        : undefined,
    value,
  );

let base: string;
before(async () => {
  base = await serve(fixtureRoot(), github());
});

const ENVELOPE = {
  contractRevision: { "plan-card": 4 },
  latestScan: { run: RUN_2, build: "5a5a5a5".padEnd(40, "0"), time: "2026-12-14T22:45:10.122Z" },
  coverage: {
    checked: ["checkout-default"],
    notChecked: [{ scenario: "checkout-long-list", reason: "fixture missing" }],
  },
};

// Exit check: a contract test per endpoint passes against fixture data.

const endpoints = [
  "/api/contracts",
  "/api/contracts/plan-card",
  "/api/findings",
  `/api/findings/${KEY}`,
  "/api/bundles/latest",
  "/api/coverage",
  "/api/ledger",
];

for (const path of endpoints) {
  test(`${path} carries the contract revision, the latest scan and coverage`, async () => {
    const { status, body } = await get(base, path);
    assert.equal(status, 200);
    const { data, ...envelope } = body;
    assert.deepEqual(envelope, ENVELOPE);
    assert.notEqual(data, undefined);
  });
}

test("/api/contracts lists the contracts, and /api/contracts/:id returns one", async () => {
  const list = await get(base, "/api/contracts");
  assert.deepEqual(at(list.body, "data", 0, "id"), "plan-card");
  assert.equal(at(list.body, "data", 0, "revision"), 4);
  const one = await get(base, "/api/contracts/plan-card");
  assert.deepEqual(one.body.data, at(list.body, "data", 0));
  assert.equal(Array.isArray(at(one.body, "data", "requirements")), true);
});

test("/api/findings lists findings with their derived state", async () => {
  const { body } = await get(base, "/api/findings");
  assert.deepEqual(at(body, "data", "github"), { status: "ok" });
  assert.equal(at(body, "data", "findings", 0, "key"), KEY);
  // The fake pull request names this finding, so it is change-pending.
  assert.equal(at(body, "data", "findings", 0, "state"), "change-pending");
  assert.equal(at(body, "data", "findings", 0, "pullRequest", "number"), 7);
});

test("/api/findings/:key returns one finding, whether or not its slashes are encoded", async () => {
  const plain = await get(base, `/api/findings/${KEY}`);
  assert.equal(at(plain.body, "data", "finding", "key"), KEY);
  assert.equal(at(plain.body, "data", "finding", "failed", "observed"), "20px");
  const encoded = await get(base, `/api/findings/${encodeURIComponent(KEY)}`);
  assert.deepEqual(encoded.body, plain.body);
});

test("/api/bundles/latest returns the newest bundle whole", async () => {
  const { body } = await get(base, "/api/bundles/latest");
  assert.equal(at(body, "data", "run"), RUN_2);
  assert.equal(at(body, "data", "observations", 0, "requirement"), "padding-rendered");
});

test("/api/coverage lists every scenario, and why one was not checked", async () => {
  const { body } = await get(base, "/api/coverage");
  assert.deepEqual(at(body, "data", "scenarios"), [
    { id: "checkout-default", checked: true },
    { id: "checkout-long-list", checked: false, reason: "fixture missing" },
  ]);
});

test("/api/ledger merges signed changes, reviews and scans, newest first", async () => {
  const { body } = await get(base, "/api/ledger");
  assert.deepEqual(at(body, "data", "reviews"), { status: "ok" });
  const entries = at(body, "data", "entries");
  assert.ok(Array.isArray(entries));
  assert.deepEqual(
    entries.map((entry) => `${at(entry, "kind")} ${at(entry, "time")}`),
    [
      "scan 2026-12-14T22:45:10.122Z",
      "scan 2026-12-13T22:45:10.121Z",
      "review 2026-12-13T11:00:00.000Z",
      "change 2026-12-13T10:00:00.000Z",
    ],
  );
  assert.deepEqual(at(entries, 2), {
    kind: "review",
    time: "2026-12-13T11:00:00.000Z",
    login: "ana",
    bot: false,
    state: "APPROVED",
    commit: "c".repeat(40),
    pullRequest: { number: 7, url: "https://example.test/pull/7" },
  });
  assert.deepEqual(at(entries, 3, "pullRequest"), {
    number: 7,
    url: "https://example.test/pull/7",
  });
  assert.equal(at(entries, 0, "failed"), 1);
});

test("an unknown contract, finding or endpoint is a 404 that still carries the envelope", async () => {
  for (const path of ["/api/contracts/nope", "/api/findings/a/b/c/d", "/api/nope", "/api"]) {
    const { status, body } = await get(base, path);
    assert.equal(status, 404, path);
    assert.equal(at(body, "error", "code"), "server/not-found");
    assert.deepEqual(body.latestScan, ENVELOPE.latestScan);
  }
});

test("with no index yet, the server says so instead of failing", async () => {
  const empty = await serve(fixtureRoot(false), github());
  const findings = await get(empty, "/api/findings");
  assert.equal(findings.status, 200);
  assert.deepEqual(
    [findings.body.latestScan, findings.body.coverage, at(findings.body, "data", "findings")],
    [null, null, []],
  );
  assert.deepEqual(findings.body.contractRevision, { "plan-card": 4 });
  assert.equal((await get(empty, "/api/bundles/latest")).status, 404);
  // Nothing has been scanned, so nothing is checked (INV-6).
  const coverage = await get(empty, "/api/coverage");
  assert.equal(at(coverage.body, "data", "scenarios", 0, "checked"), false);
});

// Exit check: with GitHub unreachable, the ledger still loads and marks reviews as unavailable.

test("with GitHub unreachable the ledger still loads, and marks reviews unavailable", async () => {
  const down = async (): Promise<never> => {
    throw new Error("GitHub answered HTTP 503");
  };
  const unreachable: GitHubPort = {
    openPullRequests: down,
    pullRequest: down,
    pullRequestsForCommit: down,
    setStatus: down,
  };
  const offline = await serve(fixtureRoot(), unreachable);
  const { status, body } = await get(offline, "/api/ledger");
  assert.equal(status, 200);
  assert.deepEqual(at(body, "data", "reviews"), {
    status: "unavailable",
    reason: "GitHub answered HTTP 503",
  });
  const entries = at(body, "data", "entries");
  assert.ok(Array.isArray(entries));
  assert.deepEqual(
    entries.map((entry) => at(entry, "kind")),
    ["scan", "scan", "change"],
  );
  // Findings load too. They cannot read change-pending, and the response says why.
  const findings = await get(offline, "/api/findings");
  assert.equal(at(findings.body, "data", "github", "status"), "unavailable");
  assert.equal(at(findings.body, "data", "findings", 0, "state"), "open");
});

test("with no GitHub remote at all the ledger says reviews are unavailable", async () => {
  const none = await serve(fixtureRoot());
  const { body } = await get(none, "/api/ledger");
  assert.equal(at(body, "data", "reviews", "status"), "unavailable");
});

// Exit check: a request from another host is refused.

function raw(
  url: string,
  options: { method?: string; headers?: Record<string, string>; path?: string },
): Promise<{ status: number; body: string }> {
  const target = new URL(url);
  return new Promise((done, failed) => {
    const request = httpRequest(
      {
        host: target.hostname,
        port: target.port,
        path: options.path ?? "/api/findings",
        method: options.method ?? "GET",
        headers: options.headers,
      },
      (response) => {
        let body = "";
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => done({ status: response.statusCode ?? 0, body }));
      },
    );
    request.on("error", failed);
    request.end();
  });
}

test("a request addressed to another host is refused", async () => {
  // A web page elsewhere can point a DNS name at 127.0.0.1. The Host header gives it away.
  const other = await raw(base, { headers: { host: "evil.example" } });
  assert.equal(other.status, 403);
  assert.match(other.body, /server\/other-host/);
  assert.ok(!other.body.includes("padding-rendered"), "no data leaks with the refusal");
  const port = new URL(base).port;
  assert.equal((await raw(base, { headers: { host: `evil.example:${port}` } })).status, 403);
  assert.equal((await raw(base, { headers: { host: `localhost:${port}` } })).status, 200);
});

test("a request from another site's page is refused", async () => {
  const cross = await raw(base, { headers: { origin: "https://evil.example" } });
  assert.equal(cross.status, 403);
  assert.match(cross.body, /server\/other-origin/);
  assert.equal((await raw(base, { headers: { origin: base } })).status, 200);
  // No header invites other origins in.
  const response = await fetch(`${base}/api/findings`);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("the server listens on 127.0.0.1 only", () => {
  const address = servers[0]?.address();
  assert.ok(typeof address === "object" && address !== null);
  assert.equal(address.address, "127.0.0.1");
});

test("the server is read-only", async () => {
  for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
    assert.equal((await raw(base, { method })).status, 405, method);
  }
});

test("static files are served from the UI folder and nowhere else", async () => {
  const ui = mkdtempSync(join(tmpdir(), "seam-ui-"));
  writeFileSync(join(ui, "index.html"), "<!doctype html><title>ui</title>");
  writeFileSync(join(ui, "app.css"), "body{}");
  writeFileSync(join(ui, "..", "secret.txt"), "outside");
  const withUi = await serve(fixtureRoot(), undefined, ui);
  const home = await fetch(`${withUi}/`);
  assert.deepEqual(
    [home.status, home.headers.get("content-type")],
    [200, "text/html; charset=utf-8"],
  );
  assert.equal(
    (await fetch(`${withUi}/app.css`)).headers.get("content-type"),
    "text/css; charset=utf-8",
  );
  assert.equal((await fetch(`${withUi}/missing.css`)).status, 404);
  for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt"]) {
    assert.equal((await raw(withUi, { path })).status, 404, path);
  }
});

test("a scan's screenshot is served from its bundle's folder, and nothing else is", async () => {
  const root = fixtureRoot();
  mkdirSync(join(root, "seam-bundles", RUN_1));
  writeFileSync(join(root, "seam-bundles", RUN_1, "shot.png"), "png bytes");
  writeFileSync(join(root, "seam-bundles", RUN_1, "notes.txt"), "not a screenshot");
  writeFileSync(join(root, "seam-bundles", "loose.png"), "outside any run");
  const url = await serve(root);
  const shot = await fetch(`${url}/evidence/${RUN_1}/shot.png`);
  assert.deepEqual([shot.status, shot.headers.get("content-type")], [200, "image/png"]);
  assert.equal(await shot.text(), "png bytes");
  for (const path of [
    `/evidence/${RUN_1}/missing.png`,
    `/evidence/${RUN_1}/notes.txt`,
    "/evidence/no-such-run/shot.png",
    `/evidence/${RUN_1}/..%2floose.png`,
    `/evidence/${RUN_1}/%2e%2e/loose.png`,
    `/evidence/${RUN_1}/a/shot.png`,
    `/evidence/${RUN_1}`,
  ]) {
    assert.equal((await raw(url, { path })).status, 404, path);
  }
});

test("the placeholder home page is served by default", async () => {
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<h1>Seam<\/h1>/);
});
