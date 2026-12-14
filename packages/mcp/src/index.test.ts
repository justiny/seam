// P17's exit checks. A real MCP client calls each tool against the fixture: over stdio for
// the server as it is started, and in memory where the test needs a fake GitHub.

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { type Bundle, FakeGitHub, isRecord, rebuildIndex } from "@seam/core";
import { createMcpServer, type ToolOptions } from "./index.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const PATH = ".seam/contracts/plan-card.json";
const RUN = "20261214T224510122Z-hosted-5a5a5a5";
const BUILD = "5a5a5a5".padEnd(40, "0");
const KEY = "plan-card/padding-rendered/checkout-default/style-equals-token";
const signed = readFileSync(join(repoRoot, PATH), "utf8");
const REVISION: number = JSON.parse(signed).revision;
const LIMIT: number = JSON.parse(signed).requirements.find(
  (each: { id: string }) => each.id === "features-max",
).max;
const MAX: number = JSON.parse(signed).requirements.findIndex(
  (r: { id: string }) => r.id === "features-max",
);

/** A repo root with the signed files, the component's source and one indexed scan. */
function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "seam-mcp-"));
  for (const path of [".seam", "tokens", "examples/checkout/src"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
  const bundle: Bundle = {
    run: RUN,
    runner: "hosted",
    scanner: "0.1.0",
    inputs: {
      target: "https://example.test",
      build: BUILD,
      contracts: [{ id: "plan-card", revision: REVISION, commit: BUILD, tokens: "7cb1cdf156c3" }],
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
        observed: "20px",
        outcome: "fail",
        evidence: "plan-card-padding.png",
      },
    ],
  };
  mkdirSync(join(root, "seam-bundles"));
  writeFileSync(join(root, "seam-bundles", `${RUN}.json`), JSON.stringify(bundle));
  assert.equal(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok, true);
  return root;
}

/** A patch that raises the feature limit and the revision. */
const draft = (baseRevision = REVISION) => ({
  component: "plan-card",
  baseRevision,
  reason: "Team plans list eight features.",
  patch: [
    { op: "test", path: `/requirements/${MAX}/id`, value: "features-max" },
    { op: "replace", path: `/requirements/${MAX}/max`, value: 8 },
    { op: "replace", path: "/revision", value: baseRevision + 1 },
  ],
});

/** Reads down a path of keys and indexes. */
function at(value: unknown, ...path: (string | number)[]): unknown {
  let current = value;
  for (const key of path) {
    if (Array.isArray(current) && typeof key === "number") current = current[key];
    else if (isRecord(current) && typeof key === "string") current = current[key];
    else return undefined;
  }
  return current;
}

/** Calls a tool and returns what it sent: the structured result, checked against the text. */
async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const [block] = result.content;
  assert.equal(block?.type, "text", name);
  const body: unknown = JSON.parse(block?.type === "text" ? block.text : "");
  assert.deepEqual(result.structuredContent, body, `${name}: text and structured content agree`);
  // Every result carries the contract revision and the latest scan's time and coverage.
  assert.deepEqual(at(body, "contractRevision"), { "plan-card": REVISION }, name);
  assert.deepEqual(
    at(body, "latestScan"),
    { run: RUN, build: BUILD, time: "2026-12-14T22:45:10.122Z" },
    name,
  );
  assert.deepEqual(
    at(body, "coverage"),
    {
      checked: ["checkout-default"],
      notChecked: [{ scenario: "checkout-long-list", reason: "fixture missing" }],
    },
    name,
  );
  assert.equal(result.isError === true, at(body, "error") !== undefined, name);
  return body;
}

/** A client joined to a server in this process, so the test can hand it a fake GitHub. */
async function connected(options: ToolOptions): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(options).connect(serverSide);
  const client = new Client({ name: "seam-test", version: "0.0.0" });
  await client.connect(clientSide);
  return client;
}

/** A GitHub whose default branch holds the signed files. The viewer is a bot account. */
function github(login = "seam-bot"): FakeGitHub {
  const fake = new FakeGitHub([]);
  fake.viewerPerson = { login, bot: true };
  fake.files.set(`main:${PATH}`, signed);
  fake.files.set(
    "main:.seam/owners.json",
    readFileSync(join(repoRoot, ".seam/owners.json"), "utf8"),
  );
  return fake;
}

// Exit check: a client script calls each tool against the fixture and checks each shape.
test("over stdio, a client lists four tools and each one answers in the expected shape", async () => {
  const root = fixtureRoot();
  const client = new Client({ name: "seam-test", version: "0.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(repoRoot, "packages/mcp/src/bin.ts")],
      cwd: root,
      // No token of any kind reaches the server, and the fixture has no GitHub remote.
      env: { PATH: process.env.PATH ?? "" },
      stderr: "pipe",
    }),
  );
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), [
      "draft_proposal",
      "get_contract",
      "list_drift",
      "list_usages",
    ]);
    // No tool signs, approves or merges.
    assert.equal(
      tools.some((tool) => /sign|approve|merge/i.test(tool.name)),
      false,
    );
    for (const tool of tools) {
      assert.equal(tool.inputSchema.type, "object", tool.name);
      assert.equal(tool.annotations?.readOnlyHint, tool.name !== "draft_proposal", tool.name);
    }

    const contract = await call(client, "get_contract", { component: "plan-card" });
    assert.equal(at(contract, "data", "contract", "id"), "plan-card");
    assert.equal(at(contract, "data", "contract", "revision"), REVISION);
    assert.equal(at(contract, "data", "signOff", "signedRevision"), REVISION);
    assert.deepEqual(at(contract, "data", "signOff", "owners"), {
      appearance: ["justiny"],
      behavior: ["justiny"],
      accessibility: ["justiny"],
    });
    assert.deepEqual(at(contract, "data", "signOff", "pending"), {
      status: "unavailable",
      reason: "no GitHub origin remote",
    });

    const drift = await call(client, "list_drift", {});
    assert.deepEqual(at(drift, "data"), {
      github: { status: "unavailable", reason: "no GitHub origin remote" },
      findings: [
        {
          key: KEY,
          component: "plan-card",
          requirement: "padding-rendered",
          scenario: "checkout-default",
          check: "style-equals-token",
          state: "open",
          expected: "24px",
          observed: "20px",
          evidence: "plan-card-padding.png",
          lastFailed: { run: RUN, build: BUILD, contractRevision: REVISION },
          latest: { run: RUN, build: BUILD, outcome: "fail" },
        },
      ],
    });
    const one = await call(client, "list_drift", { component: "plan-card" });
    assert.equal(at(one, "data", "findings", 0, "key"), KEY);

    const usages = await call(client, "list_usages", { component: "plan-card" });
    const listed = at(usages, "data", "usages");
    assert.ok(Array.isArray(listed));
    assert.deepEqual(
      listed.map((usage) => [at(usage, "kind"), at(usage, "scenario") ?? at(usage, "file")]),
      [
        ["scenario", "checkout-default"],
        ["scenario", "checkout-long-list"],
        ["import", "examples/checkout/src/main.ts"],
      ],
    );
    assert.equal(at(listed[2], "line"), 3);
    assert.equal(at(usages, "data", "usages", 0, "configured", "viewport"), "1280x800");

    const valid = await call(client, "draft_proposal", draft());
    assert.deepEqual(at(valid, "data"), {
      component: "plan-card",
      baseRevision: REVISION,
      proposedRevision: REVISION + 1,
      valid: true,
      published: false,
    });

    // Exit check: a draft built on a stale base revision is rejected with a clear error.
    const stale = await call(client, "draft_proposal", draft(REVISION - 1));
    assert.equal(at(stale, "error", "code"), "proposal/stale-base");
    assert.match(
      String(at(stale, "error", "message")),
      new RegExp(`revision ${REVISION - 1}.*revision ${REVISION}`),
    );

    // Without a bot token, publishing is refused.
    const refused = await call(client, "draft_proposal", { ...draft(), publish: true });
    assert.equal(at(refused, "error", "code"), "proposal/no-bot-token");

    const unknown = await call(client, "get_contract", { component: "../owners" });
    assert.equal(at(unknown, "error", "code"), "contract/unknown");
    // Nothing signed changed.
    assert.equal(readFileSync(join(root, PATH), "utf8"), signed);
  } finally {
    await client.close();
  }
});

// Exit check: a second publish for the same finding returns the existing pull request.
test("publishing opens a pull request as the bot, and a second publish for the finding reuses it", async () => {
  const root = fixtureRoot();
  const bot = github();
  const client = await connected({ root, github: bot, bot });

  const first = await call(client, "draft_proposal", {
    ...draft(),
    findingKey: KEY,
    publish: true,
  });
  assert.equal(at(first, "data", "published"), true);
  assert.equal(at(first, "data", "reused"), false);
  assert.deepEqual(at(first, "data", "pullRequest"), {
    number: 101,
    url: "https://example.test/pull/101",
  });
  assert.equal(bot.opened.length, 1);
  assert.match(
    bot.opened[0]?.head ?? "",
    new RegExp(`^seam/draft-plan-card-r${REVISION}-\\d{8}T\\d{9}Z$`),
  );
  assert.match(bot.opened[0]?.body ?? "", new RegExp(`^Seam-Finding: ${KEY}$`, "m"));
  assert.equal(bot.puts.length, 1);
  assert.equal(
    bot.puts[0]?.text,
    signed
      .replace(`"max": ${LIMIT}`, `"max": 8`)
      .replace(`"revision": ${REVISION}`, `"revision": ${REVISION + 1}`),
  );

  const second = await call(client, "draft_proposal", {
    ...draft(),
    findingKey: KEY,
    publish: true,
  });
  assert.equal(at(second, "data", "reused"), true);
  assert.deepEqual(at(second, "data", "pullRequest"), at(first, "data", "pullRequest"));
  assert.equal(bot.opened.length, 1);
  assert.equal(bot.puts.length, 1);

  // The finding now reads change-pending, and the contract shows the pull request waiting.
  const drift = await call(client, "list_drift", { component: "plan-card" });
  assert.equal(at(drift, "data", "findings", 0, "state"), "change-pending");
  assert.equal(at(drift, "data", "findings", 0, "pullRequest", "number"), 101);
  const contract = await call(client, "get_contract", { component: "plan-card" });
  assert.equal(at(contract, "data", "signOff", "pending", "status"), "ok");
  const waiting = at(contract, "data", "signOff", "pending", "pullRequests", 0);
  assert.equal(at(waiting, "number"), 101);
  assert.equal(at(waiting, "author"), "seam-bot");
  assert.equal(at(waiting, "proposedRevision"), REVISION + 1);
  // The bot authored it and owns nothing, so no group counts as signed (S5).
  assert.equal(at(waiting, "satisfied"), false);
  assert.deepEqual(at(waiting, "missingGroups"), ["appearance", "behavior", "accessibility"]);
  // No review was posted by any tool.
  assert.deepEqual(bot.posted, []);
  await client.close();
});

test("a token that belongs to an owner cannot publish, and nothing is written", async () => {
  const owner = github("justiny");
  const client = await connected({ root: fixtureRoot(), github: owner, bot: owner });
  const refused = await call(client, "draft_proposal", { ...draft(), publish: true });
  assert.equal(at(refused, "error", "code"), "proposal/author-is-owner");
  assert.match(
    String(at(refused, "error", "message")),
    /^The bot token belongs to justiny, who is an owner here\./,
  );
  assert.deepEqual([owner.opened.length, owner.puts.length, owner.branches.size], [0, 0, 1]);
  await client.close();
});

test("a draft is refused when the patch is wrong, the finding is another contract's, or GitHub fails", async () => {
  const bot = github();
  const client = await connected({ root: fixtureRoot(), github: bot, bot });
  const bad = await call(client, "draft_proposal", {
    ...draft(),
    patch: [{ op: "replace", path: `/requirements/${MAX}/max`, value: 8 }],
  });
  assert.equal(at(bad, "error", "code"), "proposal/revision");
  const other = await call(client, "draft_proposal", { ...draft(), findingKey: "button/x/y/z" });
  assert.equal(at(other, "error", "code"), "proposal/wrong-finding");
  const noReason = await call(client, "draft_proposal", { ...draft(), reason: " " });
  assert.equal(at(noReason, "error", "code"), "proposal/no-reason");
  // An input the schema refuses never reaches the tool.
  const malformed = await client.callTool({
    name: "draft_proposal",
    arguments: { component: "plan-card" },
  });
  assert.equal(malformed.isError, true);

  bot.openPullRequest = () =>
    Promise.reject(new Error("GitHub answered HTTP 422: Validation Failed"));
  const failed = await call(client, "draft_proposal", { ...draft(), publish: true });
  assert.deepEqual(at(failed, "error"), {
    code: "github/failed",
    message: "GitHub answered HTTP 422: Validation Failed",
  });
  assert.equal(
    at(await call(client, "list_usages", { component: "nope" }), "error", "code"),
    "contract/unknown",
  );
  assert.equal(
    at(await call(client, "list_drift", { component: "nope" }), "error", "code"),
    "contract/unknown",
  );
  await client.close();
});
