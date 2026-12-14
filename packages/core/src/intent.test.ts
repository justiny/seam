// P20: the two script halves of intent to contract. No test here runs a model.

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ASSERTION_KINDS, type Contract, loadContract, type Requirement } from "./contract.ts";
import {
  buildIntentInput,
  checkIntent,
  describeRequirement,
  INTENT_KINDS,
  type IntentAnswer,
  intentBody,
  kindShapes,
} from "./intent.ts";
import type { PatchOperation } from "./patch.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

/** A checkout with the signed files and the evals' pinned contract, so these tests hold still. */
function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "seam-intent-"));
  for (const path of [".seam", "tokens", "examples/checkout/src/components"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
  cpSync(
    join(repoRoot, "evals", "intent-to-contract", "contract.json"),
    join(root, ".seam", "contracts", "plan-card.json"),
  );
  return root;
}

const root = fixtureRoot();
const loaded = loadContract(join(root, ".seam", "contracts", "plan-card.json"));
assert.ok(loaded.ok);
const contract: Contract = loaded.contract;
const REVISION = contract.revision;
const at = (id: string) => contract.requirements.findIndex((each) => each.id === id);
const bump: PatchOperation = { op: "replace", path: "/revision", value: REVISION + 1 };

const base = {
  component: "plan-card",
  baseRevision: REVISION,
  restatement: "A script counts the features and fails above five, in every scenario.",
  rationale: "The contract already limits the features; this tightens the limit.",
};
const change: IntentAnswer = {
  ...base,
  outcome: "requirement",
  contractPatch: [
    { op: "test", path: `/requirements/${at("features-max")}/id`, value: "features-max" },
    { op: "replace", path: `/requirements/${at("features-max")}/max`, value: 5 },
    bump,
  ],
};
const gap: Requirement = {
  id: "gap-rendered",
  kind: "style-equals-token",
  part: "root",
  property: "gap",
  token: "space.4",
};
const add: IntentAnswer = {
  ...base,
  outcome: "requirement",
  contractPatch: [{ op: "add", path: "/requirements/-", value: gap }, bump],
};
const covered: IntentAnswer = { ...base, outcome: "already-covered", coveredBy: "price-largest" };
const none: IntentAnswer = { ...base, outcome: "no-kind-fits" };

const codes = (value: unknown) => {
  const result = checkIntent(root, "plan-card", value);
  return result.ok ? [] : result.errors.map((error) => error.code);
};

test("the model's input holds the sentence, the contract, its scenarios, parts, kinds and tokens", () => {
  const built = buildIntentInput(root, "plan-card", "  No card lists more than five features.  ");
  assert.ok(built.ok);
  const { input } = built;
  assert.equal(input.intent, "No card lists more than five features.");
  assert.equal(input.contract.id, "plan-card");
  assert.deepEqual(
    input.scenarios.map((scenario) => scenario.id),
    ["checkout-default", "checkout-long-list"],
  );
  assert.deepEqual(input.parts, ["action", "features", "price", "root", "title"]);
  assert.equal(input.tokens?.["space.4"], "16px");
  assert.deepEqual(
    input.kinds.map((shape) => shape.kind),
    [...INTENT_KINDS],
  );
});

test("the kinds offered to the model are the schema's, without the hand test", () => {
  // Every kind but `manual`, so a new kind in the schema is noticed here.
  assert.deepEqual(
    ASSERTION_KINDS.filter((kind) => kind !== "manual"),
    [...INTENT_KINDS],
  );
  const shapes = new Map(kindShapes().map((shape) => [shape.kind, shape]));
  assert.deepEqual(shapes.get("max-count")?.required, ["part", "selector", "max"]);
  assert.deepEqual(Object.keys(shapes.get("token-binding")?.fields ?? {}), [
    "part",
    "property",
    "token",
  ]);
  assert.deepEqual(shapes.get("axe")?.required, []);
  assert.equal(shapes.has("manual"), false);
});

test("an empty or overlong sentence, or an unknown component, gets no input", () => {
  const code = (component: string, intent: string) => {
    const built = buildIntentInput(root, component, intent);
    return built.ok ? "ok" : built.errors[0]?.code;
  };
  assert.equal(code("plan-card", "   "), "intent/empty");
  assert.equal(code("plan-card", "x".repeat(501)), "intent/too-long");
  assert.equal(code("no-such-card", "The price is large."), "intent/unknown-contract");
  assert.equal(code("../../etc/passwd", "The price is large."), "intent/unknown-contract");
});

// Exit check: the sentence becomes a max-count requirement that validates.
test("an answer that changes one requirement is accepted, with the requirement before and after", () => {
  const result = checkIntent(root, "plan-card", change);
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(
    [result.before, result.after],
    [
      { id: "features-max", kind: "max-count", part: "features", selector: "li", max: 6 },
      { id: "features-max", kind: "max-count", part: "features", selector: "li", max: 5 },
    ],
  );
  assert.equal(result.proposal?.baseRevision, REVISION);
});

test("an answer that adds one requirement is accepted", () => {
  const result = checkIntent(root, "plan-card", add);
  assert.ok(result.ok, JSON.stringify(result));
  assert.equal(result.before, undefined);
  assert.deepEqual(result.after, gap);
});

// Exit checks: an inexpressible intent produces no patch, and so does one already covered.
test("an answer that proposes nothing is accepted with no proposal", () => {
  const nothing = checkIntent(root, "plan-card", none);
  assert.ok(nothing.ok && nothing.proposal === undefined && nothing.after === undefined);
  const already = checkIntent(root, "plan-card", covered);
  assert.ok(already.ok && already.proposal === undefined);
  assert.equal(already.ok ? already.after?.id : "", "price-largest");
});

test("every way an answer can go wrong is refused with its own code", () => {
  const patchOf = (answer: IntentAnswer) => answer.contractPatch ?? [];
  const index = at("features-max");
  const table: [string, unknown, string[]][] = [
    ["not the schema's shape", { ...none, extra: 1 }, ["schema/additionalProperties"]],
    ["an unknown outcome", { ...none, outcome: "maybe" }, ["schema/enum"]],
    ["another component", { ...none, component: "other-card" }, ["intent/wrong-component"]],
    ["a stale base", { ...none, baseRevision: REVISION - 1 }, ["intent/stale-base"]],
    ["empty text", { ...none, restatement: " " }, ["intent/empty-text"]],
    [
      "no-kind-fits with a patch",
      { ...none, contractPatch: patchOf(change) },
      ["intent/unexpected-patch"],
    ],
    [
      "no-kind-fits naming a requirement",
      { ...none, coveredBy: "price-largest" },
      ["intent/unexpected-covered-by"],
    ],
    [
      "already-covered with a patch",
      { ...covered, contractPatch: patchOf(add) },
      ["intent/unexpected-patch"],
    ],
    [
      "already-covered by nothing",
      { ...covered, coveredBy: undefined },
      ["intent/unknown-requirement"],
    ],
    [
      "already-covered by an unknown id",
      { ...covered, coveredBy: "nope" },
      ["intent/unknown-requirement"],
    ],
    ["a requirement with no patch", { ...change, contractPatch: undefined }, ["intent/no-patch"]],
    [
      "a requirement that also names a cover",
      { ...change, coveredBy: "price-largest" },
      ["intent/unexpected-covered-by"],
    ],
    [
      "a change with no guard",
      { ...change, contractPatch: patchOf(change).slice(1) },
      ["intent/patch-unguarded"],
    ],
    [
      "a guard on the wrong id",
      {
        ...change,
        contractPatch: [
          { op: "test", path: `/requirements/${index}/id`, value: "target-size" },
          ...patchOf(change).slice(1),
        ],
      },
      ["intent/patch-unguarded"],
    ],
    [
      "a change to a second requirement",
      {
        ...change,
        contractPatch: [
          ...patchOf(change).slice(0, 2),
          { op: "replace", path: `/requirements/${at("target-size")}/width`, value: 1 },
          bump,
        ],
      },
      ["intent/patch-out-of-bounds"],
    ],
    [
      "a change of kind",
      {
        ...change,
        contractPatch: [
          patchOf(change)[0],
          { op: "replace", path: `/requirements/${index}/kind`, value: "axe" },
          bump,
        ],
      },
      ["intent/patch-out-of-bounds"],
    ],
    [
      "a change of id",
      {
        ...change,
        contractPatch: [
          patchOf(change)[0],
          { op: "replace", path: `/requirements/${index}/id`, value: "renamed" },
          bump,
        ],
      },
      ["intent/patch-out-of-bounds"],
    ],
    [
      "a change that also rewrites the owners",
      {
        ...change,
        contractPatch: [
          ...patchOf(change).slice(0, 2),
          { op: "replace", path: "/owners/appearance", value: ["mallory"] },
          bump,
        ],
      },
      ["intent/patch-out-of-bounds"],
    ],
    [
      "a change that removes the exceptions",
      {
        ...change,
        contractPatch: [
          ...patchOf(change).slice(0, 2),
          { op: "remove", path: "/exceptions" },
          bump,
        ],
      },
      ["intent/patch-out-of-bounds"],
    ],
    [
      "a change that leaves the requirement as it was",
      {
        ...change,
        contractPatch: [
          patchOf(change)[0],
          { op: "replace", path: `/requirements/${index}/max`, value: 6 },
          bump,
        ],
      },
      ["intent/patch-empty"],
    ],
    [
      "a guard and nothing else",
      { ...change, contractPatch: [patchOf(change)[0], bump] },
      ["intent/patch-empty"],
    ],
    [
      "two requirements added",
      {
        ...add,
        contractPatch: [
          ...patchOf(add).slice(0, 1),
          { op: "add", path: "/requirements/-", value: { id: "axe-again", kind: "axe" } },
          bump,
        ],
      },
      ["intent/patch-out-of-bounds"],
    ],
    [
      "an add that also touches the owners",
      {
        ...add,
        contractPatch: [
          patchOf(add)[0],
          { op: "replace", path: "/owners/behavior", value: ["mallory"] },
          bump,
        ],
      },
      ["intent/patch-out-of-bounds"],
    ],
    [
      "a requirement replaced whole at its index",
      {
        ...add,
        contractPatch: [{ op: "replace", path: `/requirements/${index}`, value: gap }, bump],
      },
      ["intent/patch-unguarded"],
    ],
    [
      "a hand test",
      {
        ...add,
        contractPatch: [
          {
            op: "add",
            path: "/requirements/-",
            value: {
              id: "feels-friendly",
              kind: "manual",
              statement: "The list reads as friendly.",
            },
          },
          bump,
        ],
      },
      ["intent/manual-kind"],
    ],
    [
      "a kind that does not exist",
      {
        ...add,
        contractPatch: [
          {
            op: "add",
            path: "/requirements/-",
            value: { id: "fades-in", kind: "motion", duration: 200 },
          },
          bump,
        ],
      },
      ["contract/unknown-assertion-kind"],
    ],
    [
      "a token that does not exist",
      {
        ...add,
        contractPatch: [
          { op: "add", path: "/requirements/-", value: { ...gap, token: "space.99" } },
          bump,
        ],
      },
      ["contract/unknown-token"],
    ],
    [
      "an id already in use",
      {
        ...add,
        contractPatch: [
          { op: "add", path: "/requirements/-", value: { ...gap, id: "features-max" } },
          bump,
        ],
      },
      ["contract/duplicate-requirement-id"],
    ],
    [
      "no revision change",
      { ...add, contractPatch: patchOf(add).slice(0, 1) },
      ["proposal/revision"],
    ],
  ];
  const wrong: string[] = [];
  for (const [name, value, expected] of table) {
    const got = codes(value);
    if (!expected.every((code) => got.includes(code))) {
      wrong.push(`${name}: got ${got.join(", ") || "accepted"}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("each kind is described by a script, in words, with the token's value when known", () => {
  const described = new Map(
    contract.requirements.map((each) => [
      each.id,
      describeRequirement(each, { "space.6": "24px" }),
    ]),
  );
  assert.equal(
    described.get("features-max"),
    "Opens the page, counts the elements matching `li` inside the `features` part and fails if there are more than 6.",
  );
  assert.match(
    described.get("padding-binding") ?? "",
    /written as the token `space\.6` \(24px today\)\. A literal value fails/,
  );
  assert.match(
    described.get("padding-rendered") ?? "",
    /rendered `padding` of the `root` part equals/,
  );
  assert.match(described.get("target-size") ?? "", /smaller than 44 by 44 CSS pixels/);
  assert.match(
    described.get("price-largest") ?? "",
    /larger than the text of each of: `title`, `features`, `action`/,
  );
  assert.match(described.get("action-name") ?? "", /accessible name of the `action` part/);
  assert.match(described.get("axe-clean") ?? "", /axe accessibility rules/);
  assert.match(
    described.get("keyboard-and-screen-reader") ?? "",
    /^No script checks this\. A person attests/,
  );
  // Without a token table the name stands alone.
  assert.match(describeRequirement(gap), /the token `space\.4`\.$/);
});

test("the pull request text puts the person's sentence first and a script's account before the model's", () => {
  const checked = checkIntent(root, "plan-card", change);
  assert.ok(checked.ok);
  const body = intentBody("No plan card lists\n more than five features.", checked, contract);
  assert.match(
    body,
    /^> \*\*A person stated an intent\. A model proposed the requirement below\. Nothing is decided\.\*\*/,
  );
  const order = [
    "## The intent, as written",
    "> No plan card lists more than five features.",
    "## What a script will check",
    "**`features-max`** (`max-count`), in each of: `checkout-default`, `checkout-long-list`.",
    "fails if there are more than 5.",
    "## The requirement, before and after",
    '"max": 6',
    '"max": 5',
    "## The model's restatement",
    "A model wrote this section and the next.",
    base.restatement,
    "## The model's rationale",
    base.rationale,
  ].map((text) => body.indexOf(text));
  assert.ok(
    order.every((position) => position >= 0),
    JSON.stringify(order),
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );

  const added = checkIntent(root, "plan-card", add);
  assert.ok(added.ok);
  assert.ok(intentBody("x", added, contract).includes("## The new requirement"));
  // An answer that proposes nothing has no script section to show.
  const nothing = checkIntent(root, "plan-card", none);
  assert.ok(nothing.ok);
  assert.equal(intentBody("x", nothing, contract).includes("## What a script will check"), false);
});

test("the agent's three files are present, allow no tools, and the prompt names every kind offered", () => {
  const dir = join(repoRoot, ".seam", "agents", "intent-to-contract");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "tools.json"), "utf8")), { allowed: [] });
  const prompt = readFileSync(join(dir, "prompt.md"), "utf8");
  for (const kind of INTENT_KINDS) assert.ok(prompt.includes(`\`${kind}\``), kind);
  assert.equal(prompt.includes("`manual`"), false);
  const schema = JSON.parse(readFileSync(join(dir, "output.schema.json"), "utf8"));
  assert.deepEqual(schema.properties.outcome.enum, [
    "requirement",
    "already-covered",
    "no-kind-fits",
  ]);
});

test("intent cannot invent a target part or a largest-text comparison part", () => {
  const invented = "imaginary-button";
  const requirements: Requirement[] = [
    { id: "new-button", kind: "min-size", part: invented, width: 44, height: 44 },
    { id: "title-largest", kind: "largest-text", part: "title", than: ["price", invented] },
  ];
  for (const value of requirements) {
    assert.deepEqual(
      codes({ ...add, contractPatch: [{ op: "add", path: "/requirements/-", value }, bump] }),
      ["intent/unknown-part"],
    );
  }
  assert.deepEqual(
    codes({
      ...change,
      contractPatch: [
        { op: "test", path: `/requirements/${at("features-max")}/id`, value: "features-max" },
        { op: "replace", path: `/requirements/${at("features-max")}/part`, value: invented },
        bump,
      ],
    }),
    ["intent/unknown-part"],
  );
});
