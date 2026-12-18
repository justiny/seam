import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  type Bundle,
  FakeGitHub,
  loadBundle,
  type Observation,
  unreachableGitHub,
} from "@seam/core";
import manifest from "../package.json" with { type: "json" };
import { run } from "./index.ts";

test("--version prints the package version", async () => {
  assert.deepEqual(await run(["--version"]), {
    exitCode: 0,
    stdout: `${manifest.version}\n`,
    stderr: "",
  });
});

test("no arguments prints usage", async () => {
  const result = await run([]);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /^Usage: seam/);
});

test("an unknown command exits 2 and names it", async () => {
  const result = await run(["nope"]);
  assert.equal(result.exitCode, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /unknown command "nope"/);
});

const repoRoot = join(import.meta.dirname, "..", "..", "..");

/** The signed contract's revision, read so that a contract change does not break these tests. */
const REVISION: number = JSON.parse(
  readFileSync(join(repoRoot, ".seam", "contracts", "plan-card.json"), "utf8"),
).revision;

test("validate accepts the scenario list and the pilot contract", async () => {
  const result = await run(["validate"], repoRoot);
  assert.equal(result.exitCode, 0);
  // Rules come and go by signed pull request, so this test does not count them.
  const lines = result.stdout.split("\n");
  assert.deepEqual(lines.filter((line) => !line.includes(".seam/rules/")).slice(0, 3), [
    "ok    .seam/scenarios.json  2 scenarios",
    "ok    .seam/owners.json  allowOverlap true",
    `ok    .seam/contracts/plan-card.json  plan-card revision ${REVISION}, 8 requirements`,
  ]);
  assert.match(lines.at(-2) ?? "", /^[0-9]+ valid, 0 invalid$/);
});

test("validate prints the code and pointer for a broken contract and exits 1", async () => {
  const file = "packages/core/src/fixtures/contracts/observed-field.json";
  const result = await run(["validate", file], repoRoot);
  assert.equal(result.exitCode, 1);
  assert.match(result.stdout, /contract\/observed-field {2}\/requirements\/1\/observed/);
});

test("validate fails when there is nothing to validate", async () => {
  const result = await run(["validate"], import.meta.dirname);
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /no contracts/);
});

const fixtures = "packages/core/src/fixtures/contracts";

// Exit check: a contract naming a missing scenario fails validation. So does one naming a missing token.
test("validate fails a contract that names a missing scenario", async () => {
  const result = await run(["validate", `${fixtures}/unknown-scenario.json`], repoRoot);
  assert.equal(result.exitCode, 1);
  assert.match(
    result.stdout,
    /contract\/unknown-scenario {2}\/scenarios\/2 {2}scenario "checkout-compact"/,
  );
  assert.match(result.stdout, /1 valid, 1 invalid\n$/);
});

test("validate fails a contract that names a missing token", async () => {
  const result = await run(["validate", `${fixtures}/unknown-token.json`], repoRoot);
  assert.equal(result.exitCode, 1);
  assert.match(
    result.stdout,
    /contract\/unknown-token {2}\/requirements\/0\/token {2}token "space.7"/,
  );
});

// Exit check: seam tokens resolve space.6 prints 24px and a revision.
test("tokens resolve prints the value and the tokens revision", async () => {
  const result = await run(["tokens", "resolve", "space.6"], repoRoot);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /^24px {2}revision [0-9a-f]{12} {2}tokens\/tokens\.json\n$/);
});

test("tokens resolve takes an explicit file and agrees with the default", async () => {
  const explicit = await run(
    ["tokens", "resolve", "space.6", "--file", "tokens/tokens.json"],
    repoRoot,
  );
  assert.deepEqual(explicit, await run(["tokens", "resolve", "space.6"], repoRoot));
});

test("tokens resolve fails on a missing token, a group, and bad usage", async () => {
  assert.equal((await run(["tokens", "resolve", "space.7"], repoRoot)).exitCode, 1);
  assert.match(
    (await run(["tokens", "resolve", "space"], repoRoot)).stderr,
    /token "space" is not in/,
  );
  assert.equal((await run(["tokens", "resolve"], repoRoot)).exitCode, 2);
  assert.equal((await run(["tokens", "resolve", "space.6", "--file"], repoRoot)).exitCode, 2);
  assert.match(
    (await run(["tokens", "resolve", "space.6"], import.meta.dirname)).stderr,
    /pass --file/,
  );
});

// P4: seam scan. These start a tiny server that plays the target.

const BUILD = "4f2c1a".padEnd(40, "0");

async function withTarget<T>(
  body: string,
  use: (target: string) => Promise<T>,
  status = 200,
): Promise<T> {
  const server = createServer((request, response) => {
    const found = request.url === "/seam-build.json";
    response.writeHead(found ? status : 404, { "content-type": "application/json" });
    response.end(found ? body : "{}");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(typeof address === "object" && address !== null);
  try {
    return await use(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
  }
}

const outDir = () => mkdtempSync(join(tmpdir(), "seam-scan-"));

// Exit check: the output validates against the schema.
test("scan writes a valid bundle, with scenarios it cannot open reported as not checked", async () => {
  const out = outDir();
  const result = await withTarget(JSON.stringify({ sha: BUILD }), (target) =>
    run(["scan", "--target", target, "--out", out, "--runner", "ci"], repoRoot),
  );
  assert.equal(result.stderr, "");
  assert.equal(result.exitCode, 0);

  const files = readdirSync(out);
  assert.equal(files.length, 1);
  const loaded = loadBundle(join(out, files[0] ?? ""));
  assert.deepEqual(loaded.ok ? [] : loaded.errors, []);
  assert.ok(loaded.ok);
  const { bundle } = loaded;
  assert.equal(`${bundle.run}.json`, files[0]);
  assert.match(bundle.run, /^\d{8}T\d{9}Z-ci-4f2c1a0$/);
  assert.equal(bundle.inputs.build, BUILD);
  assert.deepEqual(
    bundle.inputs.contracts.map((c) => [c.id, c.revision]),
    [["plan-card", REVISION]],
  );
  assert.match(bundle.inputs.contracts[0]?.commit ?? "", /^[0-9a-f]{40}$/);
  assert.match(bundle.inputs.contracts[0]?.tokens ?? "", /^[0-9a-f]{12}$/);
  // This target serves only the build file, so neither scenario can load.
  assert.deepEqual(bundle.coverage.checked, []);
  assert.deepEqual(
    bundle.coverage.notChecked.map((entry) => entry.scenario),
    ["checkout-default", "checkout-long-list"],
  );
  for (const entry of bundle.coverage.notChecked) {
    assert.match(
      entry.reason,
      /^cannot load http:\/\/127\.0\.0\.1:\d+\/checkout\?fixture=plans.*HTTP 404$/,
    );
  }
  assert.match(result.stdout, /scenarios checked 0, not checked 2/);
  assert.deepEqual(bundle.observations, []);
});

// Exit check: two runs write two files.
test("two scans write two files", async () => {
  const out = outDir();
  await withTarget(JSON.stringify({ sha: BUILD }), async (target) => {
    assert.equal((await run(["scan", "--target", target, "--out", out], repoRoot)).exitCode, 0);
    await new Promise((done) => setTimeout(done, 5));
    assert.equal((await run(["scan", "--target", target, "--out", out], repoRoot)).exitCode, 0);
  });
  const files = readdirSync(out);
  assert.equal(files.length, 2);
  assert.notEqual(files[0], files[1]);
});

test("scan writes nothing when the target cannot say which build it is", async () => {
  for (const [body, status, code] of [
    ["{}", 200, "scan/build-invalid"],
    [JSON.stringify({ sha: "4f2c1a" }), 200, "scan/build-invalid"],
    ["not json", 200, "scan/build-unreadable"],
    ["{}", 500, "scan/build-unreadable"],
  ] as const) {
    const out = outDir();
    const result = await withTarget(
      body,
      (target) => run(["scan", "--target", target, "--out", out], repoRoot),
      status,
    );
    assert.equal(result.exitCode, 1, code);
    assert.match(result.stderr, new RegExp(code));
    assert.deepEqual(readdirSync(out), []);
  }
});

test("scan refuses bad arguments before doing anything", async () => {
  assert.equal((await run(["scan"], repoRoot)).exitCode, 2);
  assert.equal((await run(["scan", "--target", "http://127.0.0.1:1"], repoRoot)).exitCode, 2);
  assert.equal((await run(["scan", "--target", "x", "--out", "y"], repoRoot)).exitCode, 2);
  assert.equal((await run(["scan", "--nope"], repoRoot)).exitCode, 2);
  const runner = await run(
    ["scan", "--target", "http://127.0.0.1:1", "--out", "y", "--runner", "My CI"],
    repoRoot,
  );
  assert.equal(runner.exitCode, 2);
});

// P8: seam index rebuild and seam findings. These run in a throwaway copy of the repo's signed
// files, with bundles written by hand.

const sha = (seed: string) => seed.padEnd(40, "0");
const PADDING = "plan-card/padding-rendered/checkout-default/style-equals-token";
const SIZE = "plan-card/target-size/checkout-default/min-size";

function observed(requirement: string, check: string, outcome: "pass" | "fail"): Observation {
  return {
    contract: "plan-card",
    requirement,
    scenario: "checkout-default",
    check,
    expected: "24px",
    observed: outcome === "pass" ? "24px" : "20px",
    outcome,
  };
}

function scanBundle(n: number, observations: Observation[]): Bundle {
  const build = sha(`${n}bbbbbb`);
  return {
    run: `20261213T220${n}00000Z-local-${build.slice(0, 7)}`,
    runner: "local",
    scanner: "0.1.0",
    inputs: {
      target: "http://127.0.0.1:4173",
      build,
      contracts: [{ id: "plan-card", revision: 2, commit: build, tokens: "7cb1cdf156c3" }],
    },
    coverage: { checked: ["checkout-default"], notChecked: [] },
    observations,
  };
}

function workspace(bundles: Bundle[]): string {
  const root = mkdtempSync(join(tmpdir(), "seam-findings-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  mkdirSync(join(root, "seam-bundles"));
  for (const b of bundles) {
    writeFileSync(join(root, "seam-bundles", `${b.run}.json`), JSON.stringify(b));
  }
  return root;
}

const twoScans = () =>
  workspace([
    scanBundle(1, [
      observed("padding-rendered", "style-equals-token", "fail"),
      observed("target-size", "min-size", "fail"),
    ]),
    scanBundle(2, [
      observed("padding-rendered", "style-equals-token", "fail"),
      observed("target-size", "min-size", "pass"),
    ]),
  ]);

const noPulls = { github: new FakeGitHub() };

test("index rebuild reports what it indexed", async () => {
  const result = await run(["index", "rebuild"], twoScans());
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "rebuilt seam.db: 2 bundles, 4 observations, 2 findings\n");
});

test("index rebuild takes another bundle directory, and fails when there is none", async () => {
  const root = twoScans();
  assert.equal((await run(["index", "rebuild", "--bundles", "seam-bundles"], root)).exitCode, 0);
  const missing = await run(["index", "rebuild", "--bundles", "elsewhere"], root);
  assert.equal(missing.exitCode, 1);
  assert.match(missing.stderr, /index\/no-bundles/);
});

test("findings needs an index first", async () => {
  const result = await run(["findings"], twoScans(), noPulls);
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /index\/missing.*seam index rebuild/);
});

test("findings lists each finding with its state", async () => {
  const root = twoScans();
  await run(["index", "rebuild"], root);
  const result = await run(["findings"], root, noPulls);
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.stdout.split("\n"), [
    "2 findings: 1 open, 1 verified",
    "latest scan 20261213T220200000Z-local-2bbbbbb  build 2bbbbbb  scenarios checked 1, not checked 0  (2 bundles)",
    "github: ok",
    `open            ${PADDING}  expected 24px  observed 20px`,
    `verified        ${SIZE}  expected 24px  observed 20px`,
    "",
  ]);
});

// Exit check: deleting seam.db and rebuilding gives byte-identical `seam findings --json`.
test("deleting seam.db and rebuilding gives byte-identical findings --json", async () => {
  const root = twoScans();
  await run(["index", "rebuild"], root);
  const before = await run(["findings", "--json"], root, noPulls);
  assert.equal(before.exitCode, 0);
  assert.ok(before.stdout.length > 500);

  rmSync(join(root, "seam.db"));
  assert.equal((await run(["findings", "--json"], root, noPulls)).exitCode, 1);
  await run(["index", "rebuild"], root);
  const after = await run(["findings", "--json"], root, noPulls);
  assert.ok(Buffer.from(after.stdout).equals(Buffer.from(before.stdout)));

  const body: unknown = JSON.parse(after.stdout);
  assert.ok(typeof body === "object" && body !== null && "findings" in body);
  assert.ok(Array.isArray(body.findings));
  assert.deepEqual(
    body.findings.map((f: unknown) =>
      typeof f === "object" && f !== null && "key" in f && "state" in f ? [f.key, f.state] : [],
    ),
    [
      [PADDING, "open"],
      [SIZE, "verified"],
    ],
  );
});

// Exit check: with a fake pull request carrying the trailer, the finding reads change-pending.
test("a pull request carrying the trailer makes the finding read change-pending", async () => {
  const root = twoScans();
  await run(["index", "rebuild"], root);
  const github = new FakeGitHub([
    {
      number: 12,
      url: "https://github.com/justiny/seam/pull/12",
      body: `Seam-Finding: ${PADDING}`,
    },
  ]);
  const result = await run(["findings"], root, { github });
  assert.match(result.stdout, /^2 findings: 1 change-pending, 1 verified\n/);
  assert.match(
    result.stdout,
    new RegExp(
      `change-pending {2}${PADDING} {2}expected 24px {2}observed 20px {2}pull request #12`,
    ),
  );
});

test("without GitHub, findings still load and say what they cannot know", async () => {
  const root = twoScans();
  await run(["index", "rebuild"], root);
  const down = unreachableGitHub("GitHub answered HTTP 503");
  const result = await run(["findings"], root, { github: down });
  assert.equal(result.exitCode, 0);
  assert.match(
    result.stdout,
    /github: unavailable \(GitHub answered HTTP 503\); no finding can read change-pending/,
  );
  assert.match(result.stdout, /^2 findings: 1 open, 1 verified\n/);

  const offline = await run(["findings", "--offline"], root, { github: down });
  assert.match(offline.stdout, /github: offline; no finding can read change-pending/);
});

test("a signed exception and a signed dismissal change the state and show their reason", async () => {
  const root = workspace([
    scanBundle(1, [
      observed("padding-rendered", "style-equals-token", "fail"),
      observed("target-size", "min-size", "fail"),
    ]),
  ]);
  await run(["index", "rebuild"], root);
  const path = join(root, ".seam", "contracts", "plan-card.json");
  const contract: unknown = JSON.parse(readFileSync(path, "utf8"));
  assert.ok(typeof contract === "object" && contract !== null);
  writeFileSync(
    path,
    JSON.stringify({ ...contract, exceptions: [{ requirement: "target-size", reason: "legacy" }] }),
  );
  writeFileSync(
    join(root, ".seam", "dismissed.json"),
    JSON.stringify([{ key: PADDING, reason: "font had not loaded" }]),
  );
  const result = await run(["findings"], root, noPulls);
  assert.match(result.stdout, /^2 findings: 1 excepted, 1 dismissed\n/);
  assert.match(result.stdout, /dismissed .* reason: font had not loaded/);
  assert.match(result.stdout, /excepted .* reason: legacy/);
});

// P9: the gate.

function gateRepo(observations: Observation[], notChecked: Bundle["coverage"]["notChecked"] = []) {
  const root = mkdtempSync(join(tmpdir(), "seam-gate-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  const skipped = new Set(notChecked.map((entry) => entry.scenario));
  const bundle = {
    run: "20261213T224510123Z-hosted-4f2c1a0",
    runner: "hosted",
    scanner: "0.1.0",
    inputs: {
      target: "http://127.0.0.1:4173",
      build: "4f2c1a0000000000000000000000000000000000",
      contracts: [
        {
          id: "plan-card",
          revision: 3,
          commit: "4f2c1a0000000000000000000000000000000000",
          tokens: "7cb1cdf156c3",
        },
      ],
    },
    coverage: {
      checked: ["checkout-default", "checkout-long-list"].filter((id) => !skipped.has(id)),
      notChecked,
    },
    observations,
  };
  mkdirSync(join(root, "out"));
  writeFileSync(join(root, "out", `${bundle.run}.json`), JSON.stringify(bundle));
  return root;
}

const gateObservation = (outcome: Observation["outcome"]): Observation => ({
  contract: "plan-card",
  requirement: "padding-rendered",
  scenario: "checkout-default",
  check: "style-equals-token",
  expected: "24px",
  observed: outcome === "pass" ? "24px" : "20px",
  outcome,
});

test("gate exits 0 when nothing fails, and finds the bundle in a directory", async () => {
  const root = gateRepo([gateObservation("pass")]);
  const result = await run(["gate", "out"], root);
  assert.deepEqual(
    [result.exitCode, result.stdout, result.stderr],
    [0, "clear: 0 failed, 1 passed, 0 scenarios not checked, 0 excepted, 0 need a person\n", ""],
  );
});

test("gate exits 1 on a failing observation and prints expected and observed", async () => {
  const root = gateRepo([gateObservation("fail")]);
  const result = await run(["gate", "out", "--summary", "summary.md"], root);
  assert.equal(result.exitCode, 1);
  assert.deepEqual(result.stdout.split("\n"), [
    "blocked: 1 failed, 0 passed, 0 scenarios not checked, 0 excepted, 0 need a person",
    "  fail          checkout-default  padding-rendered  expected 24px  observed 20px",
    "",
  ]);
  const summary = readFileSync(join(root, "summary.md"), "utf8");
  assert.match(summary, /^## Seam scan: blocked/);
  assert.match(summary, /\| checkout-default \| padding-rendered \| 24px \| 20px \|/);
});

test("gate exits 1 on a scenario that was not checked", async () => {
  const root = gateRepo(
    [gateObservation("pass")],
    [{ scenario: "checkout-long-list", reason: "locator matched nothing within 5s" }],
  );
  const result = await run(["gate", "out"], root);
  assert.equal(result.exitCode, 1);
  assert.match(result.stdout, /not checked {3}checkout-long-list {2}locator matched nothing/);
});

test("gate reads exceptions from the contract in the checkout", async () => {
  const root = gateRepo([gateObservation("fail")]);
  const path = join(root, ".seam", "contracts", "plan-card.json");
  const contract = JSON.parse(readFileSync(path, "utf8"));
  contract.exceptions = [{ requirement: "padding-rendered", reason: "Agreed for the pilot." }];
  writeFileSync(path, JSON.stringify(contract));
  const result = await run(["gate", "out"], root);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /^clear: 0 failed, 0 passed, 0 scenarios not checked, 1 excepted/);
  assert.match(result.stdout, /excepted .* reason: Agreed for the pilot\.\n$/);
});

test("gate refuses a missing bundle, an empty directory and an invalid bundle", async () => {
  const root = gateRepo([gateObservation("pass")]);
  assert.equal((await run(["gate"], root)).exitCode, 2);
  assert.equal((await run(["gate", "nope.json"], root)).exitCode, 1);
  mkdirSync(join(root, "empty"));
  assert.match((await run(["gate", "empty"], root)).stderr, /no bundle in empty/);
  writeFileSync(join(root, "bad.json"), "{}");
  assert.equal((await run(["gate", "bad.json"], root)).exitCode, 1);
});

// P10: the signatures command.

const HEAD_SHA = "b".repeat(40);

function signaturesRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "seam-signatures-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  return root;
}

function pullRequests(changedFiles: string[], author = "justiny") {
  const github = new FakeGitHub([{ number: 12, url: "https://example.test/pull/12", body: "" }]);
  github.details.set(12, {
    number: 12,
    author: { login: author, bot: false },
    headSha: HEAD_SHA,
    changedFiles,
    reviews: [],
  });
  return github;
}

test("signatures passes at once when nothing under .seam/ changed", async () => {
  const github = pullRequests(["examples/checkout/src/components/plan-card.css"], "someone-else");
  const result = await run(["signatures", "--pr", "12", "--post"], signaturesRepo(), { github });
  assert.deepEqual(
    [result.exitCode, result.stdout],
    [0, "#12  satisfied\n  Nothing under .seam/ changed.\n"],
  );
  assert.deepEqual(github.statuses, [
    {
      sha: HEAD_SHA,
      status: {
        state: "success",
        context: "seam/signatures",
        description: "Nothing under .seam/ changed.",
      },
    },
  ]);
});

test("signatures: the pilot's sole owner signs their own contract change", async () => {
  const github = pullRequests([".seam/contracts/plan-card.json"]);
  const result = await run(["signatures", "--pr", "12", "--post"], signaturesRepo(), { github });
  assert.equal(result.stdout, "#12  satisfied\n  Every group is signed for contract plan-card.\n");
  assert.equal(github.statuses[0]?.status.state, "success");
});

test("signatures: a contract change by someone who is not an owner is red", async () => {
  const github = pullRequests([".seam/contracts/plan-card.json"], "someone-else");
  const posted = await run(["signatures", "--post"], signaturesRepo(), { github });
  // With --post the status carries the answer.
  assert.equal(posted.exitCode, 0);
  assert.deepEqual(github.statuses[0]?.status, {
    state: "failure",
    context: "seam/signatures",
    description: "Waiting for appearance, behavior, accessibility.",
  });
  // Without it the exit code does, and nothing is written to GitHub.
  const checked = await run(["signatures", "--pr", "12"], signaturesRepo(), { github });
  assert.equal(checked.exitCode, 1);
  assert.match(checked.stdout, /^#12 {2}missing appearance, behavior, accessibility\n/);
  assert.match(checked.stdout, /appearance \(owners from contract plan-card\) needs an approval/);
  assert.equal(github.statuses.length, 1);
});

test("signatures reads owners from the checkout, not from the pull request", async () => {
  // The base checkout names another owner. The pull request's author is not one of them,
  // whatever the pull request's own copy of the contract says.
  const root = signaturesRepo();
  const path = join(root, ".seam", "contracts", "plan-card.json");
  const contract = JSON.parse(readFileSync(path, "utf8"));
  contract.owners = { appearance: ["ana"], behavior: ["ana"], accessibility: ["ana"] };
  writeFileSync(path, JSON.stringify(contract));
  const github = pullRequests([".seam/contracts/plan-card.json"]);
  const result = await run(["signatures", "--pr", "12"], root, { github });
  assert.equal(result.exitCode, 1);
});

test("signatures refuses bad arguments and reports a GitHub failure", async () => {
  const root = signaturesRepo();
  assert.equal((await run(["signatures", "--pr", "abc"], root)).exitCode, 2);
  const result = await run(["signatures", "--pr", "99"], root, { github: new FakeGitHub() });
  assert.deepEqual([result.exitCode, result.stderr], [1, "seam signatures: no pull request #99\n"]);
});

test("signatures decides every other pull request when GitHub fails on one", async () => {
  const github = pullRequests(["examples/checkout/src/main.ts"]);
  // Pull request 11 is listed as open, and GitHub cannot return it.
  const open = [
    { number: 11, url: "https://example.test/pull/11", body: "" },
    { number: 12, url: "https://example.test/pull/12", body: "" },
  ];
  github.openPullRequests = async () => open;
  const result = await run(["signatures", "--post"], signaturesRepo(), { github });
  assert.deepEqual(
    [result.exitCode, result.stderr],
    [1, "seam signatures: #11: no pull request #11\n"],
  );
  assert.equal(result.stdout, "#12  satisfied\n  Nothing under .seam/ changed.\n");
  assert.deepEqual(
    github.statuses.map(({ sha, status }) => [sha, status.state]),
    [[HEAD_SHA, "success"]],
  );
});

// P11: seam pull.

const sh = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** A repo whose origin has a seam-bundles branch holding the given runs. */
function pullRepos(runs: string[]): {
  origin: string;
  clone: string;
  publish: (run: string) => void;
} {
  const origin = mkdtempSync(join(tmpdir(), "seam-origin-"));
  sh(origin, "init", "--quiet", "--initial-branch", "main");
  sh(origin, "config", "user.name", "Test");
  sh(origin, "config", "user.email", "test@example.test");
  writeFileSync(join(origin, "README.md"), "origin\n");
  sh(origin, "add", ".");
  sh(origin, "commit", "--quiet", "--message", "start");
  sh(origin, "switch", "--quiet", "--orphan", "seam-bundles");
  const publish = (run: string) => {
    const source = gateRepo([gateObservation(run === RUN_1 ? "fail" : "pass")]);
    const bundle = JSON.parse(
      readFileSync(join(source, "out", "20261213T224510123Z-hosted-4f2c1a0.json"), "utf8"),
    );
    bundle.run = run;
    bundle.observations[0].evidence = "shot.png";
    const day = join(origin, "bundles", run.slice(0, 4), run.slice(4, 6), run.slice(6, 8));
    mkdirSync(join(day, run), { recursive: true });
    writeFileSync(join(day, `${run}.json`), JSON.stringify(bundle));
    writeFileSync(join(day, run, "shot.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]));
    sh(origin, "add", ".");
    sh(origin, "commit", "--quiet", "--message", `Add bundle ${run}`);
  };
  for (const run of runs) publish(run);
  sh(origin, "switch", "--quiet", "main");
  const clone = mkdtempSync(join(tmpdir(), "seam-clone-"));
  sh(clone, "clone", "--quiet", origin, ".");
  return {
    origin,
    clone,
    publish: (run) => {
      sh(origin, "switch", "--quiet", "seam-bundles");
      publish(run);
      sh(origin, "switch", "--quiet", "main");
    },
  };
}

const RUN_1 = "20261213T224510121Z-hosted-4f2c1a0";
const RUN_2 = "20261214T224510122Z-hosted-4f2c1a0";

test("pull copies bundles from the seam-bundles branch and rebuilds the index", async () => {
  const { clone, publish } = pullRepos([RUN_1]);
  const first = await run(["pull"], clone);
  assert.deepEqual(
    [first.exitCode, first.stderr, first.stdout.split("\n")[0]],
    [0, "", "pulled 1 new of 1 bundles from origin/seam-bundles"],
  );
  assert.match(first.stdout, /rebuilt seam\.db: 1 bundles, 1 observations, 1 findings/);
  // Evidence comes too, byte for byte.
  const shot = readFileSync(join(clone, "seam-bundles", "2026", "12", "13", RUN_1, "shot.png"));
  assert.deepEqual([...shot], [0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);

  // A later passing bundle arrives. Only it is new, and the finding is now verified.
  publish(RUN_2);
  const second = await run(["pull"], clone);
  assert.equal(second.stdout.split("\n")[0], "pulled 1 new of 2 bundles from origin/seam-bundles");
  const findings = await run(["findings", "--offline"], clone);
  assert.match(findings.stdout, /verified {2,}plan-card\/padding-rendered\/checkout-default/);
});

// Exit check: deleting seam.db and pulling again reproduces the full history.
test("deleting the index and pulling again reproduces the same findings", async () => {
  const { clone } = pullRepos([RUN_1, RUN_2]);
  await run(["pull"], clone);
  const before = (await run(["findings", "--json", "--offline"], clone)).stdout;
  rmSync(join(clone, "seam.db"));
  const again = await run(["pull"], clone);
  assert.equal(again.stdout.split("\n")[0], "pulled 0 new of 2 bundles from origin/seam-bundles");
  assert.equal((await run(["findings", "--json", "--offline"], clone)).stdout, before);

  // Losing the local copies as well changes nothing either.
  rmSync(join(clone, "seam.db"));
  rmSync(join(clone, "seam-bundles"), { recursive: true });
  assert.equal(
    (await run(["pull"], clone)).stdout.split("\n")[0],
    "pulled 2 new of 2 bundles from origin/seam-bundles",
  );
  assert.equal((await run(["findings", "--json", "--offline"], clone)).stdout, before);
});

test("pull says so when the remote has no seam-bundles branch", async () => {
  const origin = mkdtempSync(join(tmpdir(), "seam-origin-"));
  sh(origin, "init", "--quiet", "--initial-branch", "main");
  sh(origin, "config", "user.name", "Test");
  sh(origin, "config", "user.email", "test@example.test");
  writeFileSync(join(origin, "README.md"), "origin\n");
  sh(origin, "add", ".");
  sh(origin, "commit", "--quiet", "--message", "start");
  const clone = mkdtempSync(join(tmpdir(), "seam-clone-"));
  sh(clone, "clone", "--quiet", origin, ".");
  const result = await run(["pull"], clone);
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /^seam pull: cannot read seam-bundles from origin/);
  assert.equal((await run(["pull", "--remote", "bad name"], clone)).exitCode, 2);
});

// P12: seam serve.

test("serve starts the read API on 127.0.0.1 and stops when asked", async () => {
  const root = gateRepo([gateObservation("pass")]);
  let seen = "";
  const result = await run(["serve", "--port", "0"], root, {
    github: new FakeGitHub(),
    serving: async (url) => {
      seen = url;
      const response = await fetch(`${url}/api/contracts`);
      assert.equal(response.status, 200);
    },
  });
  assert.equal(result.exitCode, 0);
  assert.match(seen, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal((await run(["serve", "--port", "http"], root)).exitCode, 2);
});
