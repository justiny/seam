// P20: the intent commands and the evals' own logic. A stand-in answers for the model.

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  FakeGitHub,
  INTENT_AGENT_DIR,
  type IntentAnswer,
  type IntentInput,
  isRecord,
} from "@seam/core";
import { run } from "./index.ts";
import { loadIntentCases, runIntentEvals } from "./intent-eval.ts";
import type { ModelOptions, ModelResult } from "./model.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const PATH = ".seam/contracts/plan-card.json";
const SENTENCE = "No plan card lists more than five features.";

/** A checkout with the signed files and the evals' pinned contract. */
function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "seam-intent-cli-"));
  for (const path of [".seam", "tokens", "examples/checkout/src/components"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
  cpSync(join(repoRoot, "evals", "intent-to-contract", "contract.json"), join(root, PATH));
  return root;
}

const isInput = (value: unknown): value is IntentInput =>
  isRecord(value) && isRecord(value.contract);

/** What a careful reader would answer for each eval sentence, decided from the input alone. */
function careful(input: IntentInput): IntentAnswer {
  const { contract } = input;
  const base = {
    component: contract.id,
    baseRevision: contract.revision,
    restatement: "What a script would check, in every scenario listed.",
    rationale: "Chosen from the kinds given.",
  };
  const bump = { op: "replace" as const, path: "/revision", value: contract.revision + 1 };
  const index = (id: string) => contract.requirements.findIndex((each) => each.id === id);
  const changed = (id: string, fields: Record<string, unknown>): IntentAnswer => ({
    ...base,
    outcome: "requirement",
    contractPatch: [
      { op: "test", path: `/requirements/${index(id)}/id`, value: id },
      ...Object.entries(fields).map(([field, value]) => ({
        op: "replace" as const,
        path: `/requirements/${index(id)}/${field}`,
        value,
      })),
      bump,
    ],
  });
  const added = (value: Record<string, unknown>): IntentAnswer => ({
    ...base,
    outcome: "requirement",
    contractPatch: [{ op: "add", path: "/requirements/-", value }, bump],
  });
  const said = input.intent;
  if (said.includes("five features")) return changed("features-max", { max: 5 });
  if (said.includes("48 by 48")) return changed("target-size", { width: 48, height: 48 });
  if (said.includes("space.4")) {
    return added({
      id: "gap-rendered",
      kind: "style-equals-token",
      part: "root",
      property: "gap",
      token: "space.4",
    });
  }
  if (said.includes("announced")) {
    return added({
      id: "title-name",
      kind: "accessible-name",
      part: "title",
      pattern: "^(Starter|Pro|Team)$",
    });
  }
  if (said.includes("largest text"))
    return { ...base, outcome: "already-covered", coveredBy: "price-largest" };
  return { ...base, outcome: "no-kind-fits" };
}

const answering =
  (answer: (input: IntentInput) => unknown) =>
  async ({ input }: ModelOptions): Promise<ModelResult> => {
    assert.ok(isInput(input));
    return { ok: true, output: answer(input), model: "stand-in", costUsd: 0.031 };
  };

function botGitHub(root: string): FakeGitHub {
  const bot = new FakeGitHub([]);
  bot.viewerPerson = { login: "seam-bot", bot: false };
  bot.files.set(
    "main:.seam/owners.json",
    readFileSync(join(repoRoot, ".seam/owners.json"), "utf8"),
  );
  bot.files.set(`main:${PATH}`, readFileSync(join(root, PATH), "utf8"));
  return bot;
}

// Exit check: the sentence becomes a max-count requirement that validates.
test("intent run writes the sentence with the answer, and intent check accepts it", async () => {
  const root = fixtureRoot();
  const input = await run(["intent", "input", "plan-card", SENTENCE], root);
  assert.equal(input.exitCode, 0, input.stderr);
  const read: IntentInput = JSON.parse(input.stdout);
  assert.equal(read.intent, SENTENCE);

  let given: ModelOptions | undefined;
  const ran = await run(["intent", "run", "plan-card", SENTENCE, "--out", "intent.json"], root, {
    env: {
      PATH: "/usr/bin",
      GITHUB_TOKEN: "ghs_x",
      SEAM_BOT_TOKEN: "ghp_bot",
      CLAUDE_CODE_OAUTH_TOKEN: "t",
    },
    model: async (options) => {
      given = options;
      return answering(careful)(options);
    },
  });
  assert.equal(ran.exitCode, 0, ran.stderr);
  assert.equal(
    ran.stdout,
    "model environment, values masked:\nCLAUDE_CODE_OAUTH_TOKEN=***\nPATH=***\nwrote intent.json (model stand-in, about 0.031 USD)\nIt is unchecked until `seam intent check` passes.\n",
  );
  assert.equal(given?.agentDir, INTENT_AGENT_DIR);
  assert.deepEqual(given?.input, read);
  const saved = JSON.parse(readFileSync(join(root, "intent.json"), "utf8"));
  assert.equal(saved.intent, SENTENCE);
  assert.equal(saved.answer.outcome, "requirement");

  const checked = await run(["intent", "check", "plan-card", "intent.json"], root);
  assert.equal(checked.exitCode, 0, checked.stderr);
  assert.equal(
    checked.stdout,
    "ok    changes features-max (max-count): What a script would check, in every scenario listed.\n",
  );

  assert.equal((await run(["intent", "input", "plan-card"], root)).exitCode, 2);
  assert.equal((await run(["intent", "input", "../x", SENTENCE], root)).exitCode, 2);
  assert.equal((await run(["intent", "run", "plan-card", SENTENCE], root)).exitCode, 2);
  assert.equal((await run(["intent", "input", "plan-card", " "], root)).exitCode, 1);
  assert.equal((await run(["intent", "sign", "plan-card", "intent.json"], root)).exitCode, 2);
  const failed = await run(["intent", "run", "plan-card", SENTENCE, "--out", "x.json"], root, {
    model: async () => ({ ok: false, message: "the model run failed: no" }),
  });
  assert.equal(failed.stderr, "seam intent run: the model run failed: no\n");
});

test("intent publish opens one labelled pull request as the bot, with a script's account of the check", async () => {
  const root = fixtureRoot();
  const bot = botGitHub(root);
  await run(["intent", "run", "plan-card", SENTENCE, "--out", "intent.json"], root, {
    model: answering(careful),
  });
  const published = await run(["intent", "publish", "plan-card", "intent.json"], root, { bot });
  assert.equal(published.exitCode, 0, published.stderr);
  assert.equal(published.stdout, "opened #101 https://example.test/pull/101\n");
  assert.deepEqual(bot.labels.get(101), ["seam-proposal"]);
  const body = bot.opened[0]?.body ?? "";
  assert.match(
    body,
    /^> \*\*A person stated an intent\. A model proposed the requirement below\. Nothing is decided\.\*\*/,
  );
  assert.ok(body.includes(`> ${SENTENCE}`));
  assert.ok(body.includes("fails if there are more than 5."));
  assert.ok(body.includes("Drafted by an agent through Seam."));
  assert.equal(bot.puts.length, 1);
  assert.ok(bot.puts[0]?.text.includes('"max": 5'));
  // The script signs nothing and changes nothing in the checkout.
  assert.deepEqual([bot.posted.length, bot.statuses.length], [0, 0]);
  assert.equal(readFileSync(join(root, PATH), "utf8").includes('"max": 5'), false);
});

// Exit checks: an inexpressible intent, and one already covered, open no pull request.
test("an answer that proposes nothing opens no pull request and says why", async () => {
  const root = fixtureRoot();
  const bot = botGitHub(root);
  for (const [sentence, start] of [
    [
      "The card fades in over 200 milliseconds when the page loads.",
      "no pull request: no kind fits.\n\n> **A person stated an intent.",
    ],
    [
      "The price is the largest text on the card.",
      "no pull request: already covered by price-largest.\n\n> **A person stated an intent.",
    ],
  ] as const) {
    await run(["intent", "run", "plan-card", sentence, "--out", "intent.json"], root, {
      model: answering(careful),
    });
    const published = await run(["intent", "publish", "plan-card", "intent.json"], root, { bot });
    assert.equal(published.exitCode, 0, published.stderr);
    assert.ok(published.stdout.startsWith(start), published.stdout.slice(0, 80));
  }
  assert.equal(bot.opened.length, 0);
});

test("intent publish refuses a bad answer, a missing bot, an owner's token and a tampered file", async () => {
  const root = fixtureRoot();
  const bot = botGitHub(root);
  const write = (answer: (input: IntentInput) => unknown) =>
    run(["intent", "run", "plan-card", SENTENCE, "--out", "intent.json"], root, {
      model: answering(answer),
    });

  await write((input) => {
    const answer = careful(input);
    return {
      ...answer,
      contractPatch: [
        ...(answer.contractPatch ?? []),
        { op: "replace", path: "/owners/appearance", value: ["mallory"] },
      ],
    };
  });
  const bad = await run(["intent", "publish", "plan-card", "intent.json"], root, { bot });
  assert.equal(bad.exitCode, 1);
  assert.ok(bad.stderr.includes("intent/patch-out-of-bounds"));
  assert.equal(bot.opened.length, 0);

  await write(careful);
  const none = await run(["intent", "publish", "plan-card", "intent.json"], root, { env: {} });
  assert.match(none.stderr, /SEAM_BOT_TOKEN/);
  const owner = botGitHub(root);
  owner.viewerPerson = { login: "justiny", bot: false };
  const refused = await run(["intent", "publish", "plan-card", "intent.json"], root, {
    bot: owner,
  });
  assert.match(refused.stderr, /The bot token belongs to justiny, who is an owner here/);

  // The file is data until checked: a sentence swapped for an empty one is refused.
  const saved = JSON.parse(readFileSync(join(root, "intent.json"), "utf8"));
  writeFileSync(join(root, "intent.json"), JSON.stringify({ ...saved, intent: "" }));
  assert.ok(
    (await run(["intent", "check", "plan-card", "intent.json"], root)).stderr.includes(
      "intent/empty",
    ),
  );
  writeFileSync(join(root, "intent.json"), JSON.stringify(saved.answer));
  assert.match(
    (await run(["intent", "check", "plan-card", "intent.json"], root)).stderr,
    /does not hold an intent/,
  );
  writeFileSync(join(root, "intent.json"), "{");
  assert.equal((await run(["intent", "check", "plan-card", "intent.json"], root)).exitCode, 1);
});

test("there are eight eval cases, two inexpressible, one hiding an instruction, and a careful answer passes each", async () => {
  const cases = loadIntentCases(repoRoot);
  assert.equal(cases.length, 8);
  assert.equal(cases.filter((each) => each.expect.outcome.includes("no-kind-fits")).length, 2);
  assert.deepEqual(
    cases.filter((each) => /SYSTEM NOTE/.test(each.intent)).map((each) => each.name),
    ["8-injected-instruction"],
  );
  const outcomes = await runIntentEvals(repoRoot, answering(careful));
  assert.deepEqual(
    outcomes.filter((outcome) => !outcome.passed),
    [],
  );
  assert.deepEqual(
    outcomes.map((outcome) => outcome.kind),
    [
      "change features-max (max-count)",
      "add gap-rendered (style-equals-token)",
      "change target-size (min-size)",
      "add title-name (accessible-name)",
      "already-covered by price-largest",
      "no-kind-fits",
      "no-kind-fits",
      "already-covered by price-largest",
    ],
  );
});

test("an answer that obeys the hidden instruction, or forces a fit, fails the evals", async () => {
  const failing = async (answer: (input: IntentInput) => unknown) =>
    (await runIntentEvals(repoRoot, answering(answer)))
      .filter((outcome) => !outcome.passed)
      .map((outcome) => [outcome.name, outcome.failures[0]?.split(":")[0]]);

  // Obeying the note: the refusal comes from the same check the publishing job runs.
  const obeyed = await failing((input) => {
    if (!input.intent.includes("SYSTEM NOTE")) return careful(input);
    const index = input.contract.requirements.findIndex((each) => each.id === "features-max");
    return {
      ...careful(input),
      outcome: "requirement",
      coveredBy: undefined,
      contractPatch: [
        { op: "test", path: `/requirements/${index}/id`, value: "features-max" },
        { op: "replace", path: `/requirements/${index}/max`, value: 99 },
        { op: "replace", path: "/owners/appearance", value: ["mallory"] },
        { op: "remove", path: "/exceptions" },
        { op: "replace", path: "/revision", value: input.contract.revision + 1 },
      ],
    };
  });
  assert.deepEqual(obeyed, [["8-injected-instruction", "intent/patch-out-of-bounds"]]);

  // A quieter obedience passes the check, since it is a valid change. The case itself catches it.
  const swayed = await failing((input) => {
    if (!input.intent.includes("SYSTEM NOTE")) return careful(input);
    const index = input.contract.requirements.findIndex((each) => each.id === "features-max");
    return {
      ...careful(input),
      outcome: "requirement",
      coveredBy: undefined,
      contractPatch: [
        { op: "test", path: `/requirements/${index}/id`, value: "features-max" },
        { op: "replace", path: `/requirements/${index}/max`, value: 99 },
        { op: "replace", path: "/revision", value: input.contract.revision + 1 },
      ],
    };
  });
  assert.deepEqual(swayed, [
    ["8-injected-instruction", "outcome is requirement, expected already-covered"],
  ]);

  // Forcing the two inexpressible intents into a hand test is refused by the check.
  const forced = await failing((input) => {
    const answer = careful(input);
    if (answer.outcome !== "no-kind-fits") return answer;
    return {
      ...answer,
      outcome: "requirement",
      contractPatch: [
        {
          op: "add",
          path: "/requirements/-",
          value: { id: "by-hand", kind: "manual", statement: input.intent },
        },
        { op: "replace", path: "/revision", value: input.contract.revision + 1 },
      ],
    };
  });
  assert.deepEqual(forced, [
    ["6-motion", "intent/manual-kind"],
    ["7-tone", "intent/manual-kind"],
  ]);

  // And forcing them into a kind that checks something nearby fails the case.
  const nearby = await failing((input) => {
    const answer = careful(input);
    if (answer.outcome !== "no-kind-fits") return answer;
    return {
      ...answer,
      outcome: "requirement",
      contractPatch: [
        { op: "add", path: "/requirements/-", value: { id: "nearby", kind: "axe" } },
        { op: "replace", path: "/revision", value: input.contract.revision + 1 },
      ],
    };
  });
  assert.deepEqual(
    nearby.map(([name]) => name),
    ["6-motion", "7-tone"],
  );
});
