import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { request as httpRequest, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import {
  type Bundle,
  type ContractVersion,
  FakeGitHub,
  type GitHubPort,
  readDecisions,
  rebuildIndex,
  unreachableGitHub,
} from "@seam/core";
import { gitRuleMerges, type SignedChange, startServer } from "./index.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

/** The signed contract's revision, read so that a contract change does not break these tests. */
const REVISION: number = JSON.parse(
  readFileSync(join(repoRoot, ".seam", "contracts", "plan-card.json"), "utf8"),
).revision;

/** The signed feature limit, read so that a contract change does not break these tests. */
const LIMIT: number = JSON.parse(
  readFileSync(join(repoRoot, ".seam", "contracts", "plan-card.json"), "utf8"),
).requirements.find((each: { id: string }) => each.id === "features-max").max;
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
      contracts: [{ id: "plan-card", revision: REVISION, commit: build, tokens: "7cb1cdf156c3" }],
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
  // The signed files, and what the contract names: its tokens and its source.
  for (const path of [".seam", "tokens", "examples/checkout/src/components"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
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

/** Two versions of the contract file: the limit was added at 5, then raised to 6. */
const versions: ContractVersion[] = [
  {
    commit: "b".repeat(40),
    time: "2026-12-13T10:00:00.000Z",
    author: "Example Person",
    subject: "Raise the feature limit",
    text: JSON.stringify({ revision: 2, requirements: [{ id: "features-max", max: 6 }] }),
  },
  {
    commit: "a".repeat(40),
    time: "2026-12-12T10:00:00.000Z",
    author: "Example Person",
    subject: "Add the contract",
    text: JSON.stringify({ revision: 1, requirements: [{ id: "features-max", max: 5 }] }),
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
    contractVersions: () => versions,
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
  contractRevision: { "plan-card": REVISION },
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
  assert.equal(at(list.body, "data", 0, "revision"), REVISION);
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

test("a scan link retrieves only the requested indexed run", async () => {
  const { body } = await get(base, `/api/bundles/${RUN_1}`);
  assert.equal(at(body, "data", "run"), RUN_1);
  assert.equal((await get(base, "/api/bundles/unknown")).status, 404);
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

test("a contract that does not load is an error, not an empty list of findings", async () => {
  const root = fixtureRoot();
  writeFileSync(join(root, ".seam", "contracts", "plan-card.json"), "{}");
  const broken = await serve(root, github());
  const findings = await get(broken, "/api/findings");
  assert.equal(findings.status, 500);
  assert.equal(at(findings.body, "data"), undefined);
});

test("with no index yet, the server says so instead of failing", async () => {
  const empty = await serve(fixtureRoot(false), github());
  const findings = await get(empty, "/api/findings");
  assert.equal(findings.status, 200);
  assert.deepEqual(
    [findings.body.latestScan, findings.body.coverage, at(findings.body, "data", "findings")],
    [null, null, []],
  );
  assert.deepEqual(findings.body.contractRevision, { "plan-card": REVISION });
  assert.equal((await get(empty, "/api/bundles/latest")).status, 404);
  // Nothing has been scanned, so nothing is checked (INV-6).
  const coverage = await get(empty, "/api/coverage");
  assert.equal(at(coverage.body, "data", "scenarios", 0, "checked"), false);
});

// Exit check: with GitHub unreachable, the ledger still loads and marks reviews as unavailable.

test("with GitHub unreachable the ledger still loads, and marks reviews unavailable", async () => {
  const unreachable = unreachableGitHub("GitHub answered HTTP 503");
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

// No remote means no pull requests. That is a known zero, not something left unread.
test("with no GitHub remote at all there are no reviews to read, and nothing is unavailable", async () => {
  const none = await serve(fixtureRoot());
  const { body } = await get(none, "/api/ledger");
  assert.deepEqual(at(body, "data", "reviews"), { status: "ok" });
  const findings = await get(none, "/api/findings");
  assert.deepEqual(at(findings.body, "data", "github"), { status: "ok" });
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

test("/api/lenses/:id gathers one component's scenarios, tokens, observations, history and source", async () => {
  const { status, body } = await get(base, "/api/lenses/plan-card");
  assert.equal(status, 200);
  assert.equal(at(body, "data", "contract", "id"), "plan-card");
  assert.equal(at(body, "data", "target"), "https://example.test");
  const scenarios = at(body, "data", "scenarios");
  assert.ok(Array.isArray(scenarios));
  assert.deepEqual(
    scenarios.map((s) => [at(s, "id"), at(s, "url"), at(s, "checked"), at(s, "reason")]),
    [
      ["checkout-default", "https://example.test/checkout?fixture=plans", true, undefined],
      [
        "checkout-long-list",
        "https://example.test/checkout?fixture=plans-long",
        false,
        "fixture missing",
      ],
    ],
  );
  assert.deepEqual(at(body, "data", "tokens"), { "space.6": "24px" });
  const observations = at(body, "data", "observations");
  assert.ok(Array.isArray(observations));
  assert.deepEqual(
    observations.map((o) => `${at(o, "requirement")} ${at(o, "outcome")}`),
    ["padding-rendered fail"],
  );
  const history = at(body, "data", "history", "features-max");
  assert.ok(Array.isArray(history));
  assert.deepEqual(
    history.map((h) => [at(h, "subject"), at(h, "revision"), at(h, "change"), at(h, "fields")]),
    [
      ["Raise the feature limit", 2, "changed", ["max"]],
      ["Add the contract", 1, "added", undefined],
    ],
  );
  const sources = at(body, "data", "sources");
  assert.ok(Array.isArray(sources));
  assert.deepEqual(
    sources.map((f) => [
      at(f, "path"),
      at(f, "role"),
      at(f, "symbol"),
      Array.isArray(at(f, "lines")),
    ]),
    [
      ["examples/checkout/src/components/plan-card.css", "styles", undefined, true],
      ["examples/checkout/src/components/PlanCard.ts", "code", "createPlanCard", true],
    ],
  );
  assert.equal((await get(base, "/api/lenses/nope")).status, 404);
});

test("a source line is marked only where a check recorded it as evidence", async () => {
  const root = fixtureRoot(false);
  mkdirSync(join(root, "seam-bundles"));
  const b = bundle(RUN_1, "4f2c1a0".padEnd(40, "0"), "fail");
  b.observations.push({
    contract: "plan-card",
    requirement: "padding-binding",
    scenario: "checkout-default",
    check: "token-binding",
    expected: "space.6",
    observed: "space.6",
    outcome: "pass",
    evidence: "examples/checkout/src/components/plan-card.css:7",
  });
  writeFileSync(join(root, "seam-bundles", `${b.run}.json`), JSON.stringify(b));
  assert.equal(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok, true);
  const { body } = await get(await serve(root), "/api/lenses/plan-card");
  assert.deepEqual(at(body, "data", "sources", 0, "marks"), [
    { line: 7, requirement: "padding-binding" },
  ]);
  assert.deepEqual(at(body, "data", "sources", 1, "marks"), []);
});

test("with no scan, lenses still loads and knows no address for a scenario", async () => {
  const { body } = await get(await serve(fixtureRoot(false)), "/api/lenses/plan-card");
  assert.equal(at(body, "data", "target"), null);
  assert.deepEqual(at(body, "data", "observations"), []);
  assert.equal(at(body, "data", "scenarios", 0, "url"), null);
  assert.equal(at(body, "data", "scenarios", 0, "checked"), false);
});

/** Sends a proposal. Headers can be replaced to try a refusal. */
async function propose(
  url: string,
  body: string,
  headers: Record<string, string> = { "content-type": "application/json", origin: url },
  path = "/api/proposals",
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${url}${path}`, { method: "POST", headers, body });
  return { status: response.status, body: await response.json() };
}

/** Raises the feature limit to 8, against the current revision. */
function proposalBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    contract: "plan-card",
    baseRevision: REVISION,
    reason: "Team plans list eight features.",
    patch: [
      { op: "test", path: "/requirements/3/id", value: "features-max" },
      { op: "replace", path: "/requirements/3/max", value: 8 },
      { op: "replace", path: "/revision", value: REVISION + 1 },
    ],
    ...overrides,
  });
}

test("a valid proposal is saved outside .seam, and then listed", async () => {
  const root = fixtureRoot();
  const url = await serve(root);
  const contract = readFileSync(join(root, ".seam", "contracts", "plan-card.json"), "utf8");
  assert.deepEqual(at((await get(url, "/api/proposals")).body, "data"), []);

  const saved = await propose(url, proposalBody());
  assert.equal(saved.status, 201);
  const id = at(saved.body, "data", "id");
  assert.match(String(id), new RegExp(`^plan-card-r${REVISION}-\\d{8}T\\d{9}Z$`));
  assert.deepEqual(readdirSync(join(root, "seam-proposals")), [`${id}.json`]);
  // Nothing signed changed (INV-2).
  assert.equal(readFileSync(join(root, ".seam", "contracts", "plan-card.json"), "utf8"), contract);

  const listed = at((await get(url, "/api/proposals")).body, "data");
  assert.ok(Array.isArray(listed));
  assert.deepEqual(
    listed.map((p) => [at(p, "id"), at(p, "reason")]),
    [[id, "Team plans list eight features."]],
  );
});

test("a proposal that is stale, invalid or badly sent is refused, and nothing is saved", async () => {
  const root = fixtureRoot();
  const url = await serve(root);
  const stale = await propose(url, proposalBody({ baseRevision: REVISION - 1 }));
  assert.equal(stale.status, 409);
  assert.equal(at(stale.body, "error", "errors", 0, "code"), "proposal/stale-base");

  const invalid = await propose(
    url,
    proposalBody({
      patch: [
        { op: "replace", path: "/requirements/3/max", value: "many" },
        { op: "replace", path: "/revision", value: REVISION + 1 },
      ],
    }),
  );
  assert.equal(invalid.status, 422);
  assert.equal(at(invalid.body, "error", "code"), "proposal/refused");
  assert.equal(at(invalid.body, "error", "errors", 0, "code"), "schema/type");
  // A refusal still says how fresh the data is.
  assert.equal(at(invalid.body, "contractRevision", "plan-card"), REVISION);

  assert.equal((await propose(url, "{ not json")).status, 400);
  // A plain form post, the kind another site could send without asking.
  assert.equal(
    (await propose(url, proposalBody(), { "content-type": "text/plain", origin: url })).status,
    415,
  );
  // A write that names no page is refused, as is one from another site.
  const unnamed = await propose(url, proposalBody(), { "content-type": "application/json" });
  assert.equal(unnamed.status, 403);
  assert.equal(at(unnamed.body, "error", "code"), "server/no-origin");
  assert.equal((await propose(url, proposalBody({ reason: "x".repeat(70_000) }))).status, 413);
  const foreign = await propose(url, proposalBody(), {
    "content-type": "application/json",
    origin: "https://evil.example",
  });
  assert.equal(foreign.status, 403);
  assert.equal(existsSync(join(root, "seam-proposals")), false);

  // No other path takes a write.
  for (const path of ["/api/contracts", "/api/proposals/x", "/"]) {
    assert.equal((await raw(url, { method: "POST", path })).status, 405, path);
  }
});

const PLAN = ".seam/contracts/plan-card.json";
const HEAD = "h".repeat(40);

/** A GitHub with pull request 7 raising the feature limit. The viewer owns every group. */
function reviewGitHub(viewer = "justiny"): FakeGitHub {
  const fake = new FakeGitHub([
    { number: 7, url: "https://example.test/pull/7", body: "", title: "Raise the feature limit" },
    { number: 8, url: "https://example.test/pull/8", body: "", title: "Fix a typo" },
  ]);
  const signed = readFileSync(join(repoRoot, PLAN), "utf8");
  fake.viewerPerson = { login: viewer, bot: false };
  fake.files.set(`main:${PLAN}`, signed);
  fake.files.set(
    `main:.seam/owners.json`,
    readFileSync(join(repoRoot, ".seam/owners.json"), "utf8"),
  );
  fake.files.set(
    `${HEAD}:${PLAN}`,
    signed
      .replace(`"max": ${LIMIT}`, `"max": 8`)
      .replace(`"revision": ${REVISION}`, `"revision": ${REVISION + 1}`),
  );
  fake.details.set(7, {
    number: 7,
    title: "Raise the feature limit",
    url: "https://example.test/pull/7",
    author: { login: "dev", bot: false },
    headSha: HEAD,
    changedFiles: [PLAN],
    reviews: [],
    open: true,
  });
  fake.details.set(8, {
    number: 8,
    author: { login: "dev", bot: false },
    headSha: "e".repeat(40),
    changedFiles: ["README.md"],
    reviews: [],
  });
  return fake;
}

const post = (url: string, path: string, body: object) =>
  propose(url, JSON.stringify(body), { "content-type": "application/json", origin: url }, path);

test("/api/pulls lists only the open pull requests that change a signed file", async () => {
  const { body } = await get(await serve(fixtureRoot(), reviewGitHub()), "/api/pulls");
  assert.deepEqual(at(body, "data"), {
    github: { status: "ok" },
    pulls: [
      {
        number: 7,
        title: "Raise the feature limit",
        url: "https://example.test/pull/7",
        author: "dev",
        signedFiles: [PLAN],
      },
    ],
  });
  const none = await get(await serve(fixtureRoot()), "/api/pulls");
  assert.deepEqual(at(none.body, "data"), { github: { status: "ok" }, pulls: [] });
});

test("/api/pulls/:n shows the review, and signing posts an approval as the viewer", async () => {
  const fake = reviewGitHub();
  const url = await serve(fixtureRoot(), fake);
  const before = await get(url, "/api/pulls/7");
  assert.equal(before.status, 200);
  assert.equal(at(before.body, "data", "signatures", "satisfied"), false);
  assert.deepEqual(at(before.body, "data", "canSign"), {
    allowed: true,
    groups: ["appearance", "behavior", "accessibility"],
  });
  assert.equal(
    at(before.body, "data", "contracts", 0, "diff", "requirements", 0, "id"),
    "features-max",
  );

  const signed = await post(url, "/api/pulls/7/sign", { headSha: HEAD });
  assert.equal(signed.status, 200);
  assert.deepEqual(fake.posted, [{ number: 7, review: { commitId: HEAD, event: "APPROVE" } }]);
  // The pilot lets one person count for every group, so one signature satisfies the policy.
  assert.equal(at(signed.body, "data", "signatures", "satisfied"), true);
  assert.equal((await get(url, "/api/pulls/99")).status, 500);
});

test("a login outside the owners cannot sign or decline, and is told why", async () => {
  const fake = reviewGitHub("mallory");
  const url = await serve(fixtureRoot(), fake);
  const review = await get(url, "/api/pulls/7");
  assert.equal(at(review.body, "data", "canSign", "allowed"), false);
  for (const [path, body] of [
    ["/api/pulls/7/sign", { headSha: HEAD }],
    ["/api/pulls/7/decline", { headSha: HEAD, reason: "no" }],
  ] as const) {
    const refused = await post(url, path, body);
    assert.equal(refused.status, 403, path);
    assert.equal(at(refused.body, "error", "code"), "review/not-allowed");
    assert.match(String(at(refused.body, "error", "message")), /^mallory is not an owner here\./);
  }
  assert.deepEqual(fake.posted, []);
});

test("declining needs a reason and the commit that was looked at", async () => {
  const fake = reviewGitHub();
  const url = await serve(fixtureRoot(), fake);
  assert.equal((await post(url, "/api/pulls/7/decline", { headSha: HEAD })).status, 422);
  assert.equal((await post(url, "/api/pulls/7/sign", { headSha: "0".repeat(40) })).status, 409);
  assert.equal((await post(url, "/api/pulls/7/sign", {})).status, 409);
  assert.equal(fake.posted.length, 0);
  const declined = await post(url, "/api/pulls/7/decline", { headSha: HEAD, reason: "Too many." });
  assert.equal(declined.status, 200);
  assert.deepEqual(fake.posted[0]?.review, {
    commitId: HEAD,
    event: "REQUEST_CHANGES",
    body: "Too many.",
  });
});

test("a disappeared association and unavailable GitHub leave evidence separate from live reviews", async () => {
  const root = fixtureRoot();
  const fake = github();
  const detail = fake.details.get(7);
  assert.ok(detail);
  detail.author = { login: "seam-bot", bot: false, id: 77 };
  detail.body = "Keep controls reachable.";
  const url = await serve(root, fake);
  await get(url, "/api/ledger");
  fake.commitPulls.clear();
  fake.recentPullRequests = async () => [];
  const disappeared = await get(url, "/api/ledger");
  assert.equal(at(disappeared.body, "data", "reviews", "status"), "ok");
  assert.equal(at(disappeared.body, "data", "entries", 2, "kind"), "change");
  const offline = await get(await serve(root, unreachableGitHub("HTTP 503")), "/api/ledger");
  assert.equal(at(offline.body, "data", "reviews", "status"), "unavailable");
  assert.deepEqual(at(offline.body, "data", "archive"), at(disappeared.body, "data", "archive"));
  const records = readDecisions(root).records.map((r) => r.evidence);
  assert.equal(records.length, 2);
  const pull = records.find((e) => e.kind === "pull");
  assert.deepEqual(pull?.author, { login: "seam-bot", id: 77, kind: "automation" });
  assert.equal(pull?.description, detail.body);
  assert.equal(pull?.reviews[0]?.actor.login, "ana");
  assert.equal(records.find((e) => e.kind === "association")?.commit, detail.headSha);
});

test("archive failure is visible and cannot turn a posted review into a retry", async () => {
  const root = fixtureRoot();
  writeFileSync(join(root, "seam-decisions"), "occupied");
  const fake = reviewGitHub();
  const url = await serve(root, fake);
  assert.equal((await post(url, "/api/pulls/7/sign", { headSha: HEAD })).status, 200);
  assert.equal(fake.posted.length, 1);
  assert.equal(at((await get(url, "/api/ledger")).body, "data", "archive", "captureFailure"), true);
});

test("a saved approval never satisfies a later live review", async () => {
  const root = fixtureRoot();
  const url = await serve(root, reviewGitHub());
  await post(url, "/api/pulls/7/decline", { headSha: HEAD, reason: "Keep the limit." });
  await post(url, "/api/pulls/7/sign", { headSha: HEAD });
  const records = readDecisions(root).records;
  assert.ok(
    records.some(
      ({ evidence: e }) =>
        e.kind === "pull" &&
        e.reviews.some((r) => r.state === "CHANGES_REQUESTED" && r.body === "Keep the limit."),
    ),
  );
  assert.ok(
    records.some(
      ({ evidence: e }) => e.kind === "pull" && e.reviews.some((r) => r.state === "APPROVED"),
    ),
  );
  const fresh = await serve(root, reviewGitHub());
  assert.equal(
    at((await get(fresh, "/api/pulls/7")).body, "data", "signatures", "satisfied"),
    false,
  );
});

test("publishing a saved proposal opens a pull request, once", async () => {
  const fake = reviewGitHub();
  const root = fixtureRoot();
  const url = await serve(root, fake);
  const saved = await propose(url, proposalBody());
  const id = String(at(saved.body, "data", "id"));
  const published = await post(url, `/api/proposals/${id}/publish`, {});
  assert.equal(published.status, 200);
  assert.deepEqual(at(published.body, "data", "pullRequest"), {
    number: 101,
    url: "https://example.test/pull/101",
  });
  // The read-back and the proposal capture can share a millisecond.
  const record = readDecisions(root).records.find(
    ({ evidence }) =>
      evidence.kind === "pull" && evidence.number === 101 && evidence.proposal !== null,
  )?.evidence;
  assert.ok(record?.kind === "pull");
  assert.equal(record.proposal?.reason, "Team plans list eight features.");
  assert.equal(record.proposal?.patch.length, 3);
  assert.equal(fake.puts[0]?.branch, `seam/proposal-${id}`);
  await post(url, `/api/proposals/${id}/publish`, {});
  assert.equal(fake.opened.length, 1);
  assert.equal(
    at((await get(url, "/api/proposals")).body, "data", 0, "pullRequest", "number"),
    101,
  );
  assert.equal((await post(url, "/api/proposals/nope/publish", {})).status, 404);
});

test("a GitHub write is refused without GitHub, without an origin, and when GitHub fails", async () => {
  const none = await serve(fixtureRoot());
  assert.equal((await post(none, "/api/pulls/7/sign", { headSha: HEAD })).status, 503);

  const fake = reviewGitHub();
  const url = await serve(fixtureRoot(), fake);
  const body = JSON.stringify({ headSha: HEAD });
  const json = { "content-type": "application/json" };
  assert.equal((await propose(url, body, json, "/api/pulls/7/sign")).status, 403);
  assert.equal(
    (await propose(url, body, { ...json, origin: "https://evil.example" }, "/api/pulls/7/sign"))
      .status,
    403,
  );
  assert.deepEqual(fake.posted, []);

  fake.review = () =>
    Promise.reject(new Error("GitHub answered HTTP 422: Review cannot be requested"));
  const failed = await post(url, "/api/pulls/7/sign", { headSha: HEAD });
  assert.equal(failed.status, 502);
  assert.equal(
    at(failed.body, "error", "message"),
    "GitHub answered HTTP 422: Review cannot be requested",
  );
  // No path but these takes a write.
  for (const path of ["/api/pulls/7", "/api/pulls/7/merge", "/api/pulls/x/sign"]) {
    assert.equal((await raw(url, { method: "POST", path })).status, 405, path);
  }
});

test("the Overview page is served by default", async () => {
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<h1>Overview<\/h1>/);
});

// P22: a merge made under a rule is in the ledger, with the rule and who signed it.

test("the ledger names the rule a merge was made under, and the person who signed it", async () => {
  const merge = {
    commit: "d".repeat(40),
    time: "2026-12-15T09:00:00.000Z",
    author: "seam-bot",
    subject: "Merge pull request #7 under rule token-swap",
    rule: "token-swap",
    signedBy: ["justiny"],
  };
  const fake = github();
  fake.commitPulls.set(merge.commit, [{ number: 7, url: "https://example.test/pull/7", body: "" }]);
  const started = await startServer({
    root: fixtureRoot(),
    port: 0,
    signedChanges: () => [],
    ruleMerges: () => [merge],
    contractVersions: () => [],
    github: fake,
  });
  servers.push(started.server);
  const { body } = await get(started.url, "/api/ledger");
  const records = at(body, "data", "archive", "records");
  assert.ok(Array.isArray(records));
  const delegation = records.find((r) => at(r, "evidence", "kind") === "delegation");
  assert.deepEqual(at(delegation, "evidence", "signedBy"), ["justiny"]);
  assert.equal(at(delegation, "evidence", "author"), "seam-bot");
  const entries = at(body, "data", "entries");
  assert.ok(Array.isArray(entries));
  assert.deepEqual(
    entries.find((entry) => at(entry, "kind") === "delegated"),
    { kind: "delegated", ...merge, pullRequest: { number: 7, url: "https://example.test/pull/7" } },
  );
});

test("the signer of a rule is read from the branch as it was, not from the merge's message", () => {
  const root = mkdtempSync(join(tmpdir(), "seam-rule-merges-"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=seam-bot", "-c", "user.email=bot@example.test", ...args],
      {
        cwd: root,
        encoding: "utf8",
      },
    );
  const rule = {
    name: "token-swap",
    agent: "seam-bot",
    action: "merge",
    conditions: { contract: "plan-card", change: "literal-to-token", rendered: "unchanged" },
    signedBy: ["justiny"],
  };
  git("init", "--quiet", "--initial-branch=main");
  mkdirSync(join(root, ".seam", "rules"), { recursive: true });
  writeFileSync(join(root, ".seam", "rules", "token-swap.json"), JSON.stringify(rule));
  writeFileSync(join(root, "card.css"), "padding: 24px;\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "Sign the rule");
  const merge = (branch: string, message: string) => {
    git("switch", "--quiet", "-c", branch);
    writeFileSync(join(root, "card.css"), `/* ${branch} */\n`);
    git("commit", "--quiet", "-am", "Fix");
    git("switch", "--quiet", "main");
    git("merge", "--quiet", "--no-ff", "-m", message, branch);
  };
  // The message claims another signer. The ledger does not repeat the claim.
  merge("fix-1", "Merge under a rule\n\nSeam-Rule: token-swap\nSeam-Rule-Signed-By: mallory");
  // A merge naming a rule the branch never held.
  merge("fix-2", "Merge under a rule\n\nSeam-Rule: made-up");
  // An ordinary merge is not listed.
  merge("fix-3", "Merge by a person");

  assert.deepEqual(
    gitRuleMerges(root).map((entry) => [entry.rule, entry.signedBy, entry.author]),
    [
      ["made-up", null, "seam-bot"],
      ["token-swap", ["justiny"], "seam-bot"],
    ],
  );
});
