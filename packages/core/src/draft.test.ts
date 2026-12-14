import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Bundle, Observation } from "./bundle.ts";
import { buildDraftInput, checkDraft, type Draft, draftBody } from "./draft.ts";
import { rebuildIndex } from "./index-db.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const RUN = "20261214T224510122Z-hosted-5a5a5a5";
const BUILD = "5a5a5a5".padEnd(40, "0");
const KEY = "plan-card/padding-rendered/checkout-default/style-equals-token";
const REF = `${RUN}#padding-rendered/checkout-default/style-equals-token`;
const OTHER = `${RUN}#padding-rendered/checkout-long-list/style-equals-token`;
const signed = JSON.parse(readFileSync(join(repoRoot, ".seam/contracts/plan-card.json"), "utf8"));
const REVISION: number = signed.revision;
const INDEX: number = signed.requirements.findIndex(
  (r: { id: string }) => r.id === "padding-rendered",
);

const seen = (requirement: string, scenario: string, check: string, rest: Partial<Observation>) =>
  ({
    contract: "plan-card",
    requirement,
    scenario,
    check,
    expected: "24px",
    observed: "24px",
    outcome: "pass",
    ...rest,
  }) satisfies Observation;

/** A checkout with the signed files, and one scan in which the default card's padding failed. */
function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "seam-draft-"));
  for (const path of [".seam", "tokens", "examples/checkout/src/components"]) {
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
    coverage: { checked: ["checkout-default", "checkout-long-list"], notChecked: [] },
    observations: [
      seen("padding-rendered", "checkout-default", "style-equals-token", {
        observed: "20px",
        outcome: "fail",
        evidence: "examples/checkout/src/components/plan-card.css:7",
      }),
      seen("padding-rendered", "checkout-long-list", "style-equals-token", {}),
      seen("features-max", "checkout-default", "max-count", { expected: "<= 6", observed: "4" }),
    ],
  };
  mkdirSync(join(root, "seam-bundles"));
  writeFileSync(join(root, "seam-bundles", `${RUN}.json`), JSON.stringify(bundle));
  assert.equal(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok, true);
  return root;
}

const draft = (rest: Partial<Draft> = {}): Draft => ({
  findingKey: KEY,
  baseRevision: REVISION,
  kind: "fix-code",
  summary: "The card's padding is 20px where the contract asks for 24px.",
  rationale: "The default scenario renders 20px. Nothing shows the owners changed the token.",
  evidenceRefs: [REF],
  confidence: 0.8,
  ...rest,
});

const codes = (root: string, value: unknown, key = KEY) => {
  const result = checkDraft(root, key, value);
  return result.ok ? [] : result.errors.map((error) => error.code);
};

test("the model's input holds the finding, the contract, cited observations and the evidence", async () => {
  const root = fixtureRoot();
  const result = await buildDraftInput(root, KEY, (sha) =>
    sha === BUILD ? ["Merge pull request #9", "Tighten the card\n\nDesign signed off."] : undefined,
  );
  assert.ok(result.ok);
  const { input } = result;
  assert.deepEqual(input.finding, {
    key: KEY,
    state: "open",
    requirement: "padding-rendered",
    scenario: "checkout-default",
    check: "style-equals-token",
    expected: "24px",
    observed: "20px",
    firstFailedRun: RUN,
    lastFailedRun: RUN,
    build: BUILD,
  });
  assert.equal(input.contract.revision, REVISION);
  assert.equal(input.contract.requirementIndex, INDEX);
  // Only this requirement's observations, each with the name it is cited by.
  assert.deepEqual(
    input.observations.map((o) => [o.ref, o.observed, o.outcome]),
    [
      [REF, "20px", "fail"],
      [OTHER, "24px", "pass"],
    ],
  );
  assert.equal(input.evidence?.name, "examples/checkout/src/components/plan-card.css:7");
  assert.match(input.evidence?.excerpt ?? "", /^7: .*padding/m);
  assert.deepEqual(input.commit, {
    sha: BUILD,
    message: "Merge pull request #9",
    merged: ["Tighten the card\n\nDesign signed off."],
  });
  assert.equal(input.tokens?.["space.5"], "20px");
  assert.equal(input.tokens?.["space.6"], "24px");

  const unknown = await buildDraftInput(root, "plan-card/nope/x/y");
  assert.deepEqual(unknown.ok ? [] : unknown.errors.map((e) => e.code), ["draft/unknown-finding"]);
  assert.equal((await buildDraftInput(root, KEY)).ok && true, true);
});

test("evidence that points outside the checkout is named but never read", async () => {
  const root = fixtureRoot();
  const path = join(root, "seam-bundles", `${RUN}.json`);
  const bundle: Bundle = JSON.parse(readFileSync(path, "utf8"));
  const [first] = bundle.observations;
  assert.ok(first);
  first.evidence = "../../../../etc/hosts:1";
  writeFileSync(path, JSON.stringify(bundle));
  assert.equal(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok, true);
  const result = await buildDraftInput(root, KEY);
  assert.ok(result.ok);
  assert.deepEqual(result.input.evidence, { name: "../../../../etc/hosts:1" });
});

test("a draft that fits the schema, the finding, the revision and the bundles is accepted", () => {
  const root = fixtureRoot();
  const fix = checkDraft(root, KEY, draft());
  assert.ok(fix.ok);
  assert.equal(fix.proposal, undefined);

  const change = checkDraft(
    root,
    KEY,
    draft({
      kind: "change-contract",
      evidenceRefs: [REF, OTHER],
      contractPatch: [
        { op: "test", path: `/requirements/${INDEX}/id`, value: "padding-rendered" },
        { op: "replace", path: `/requirements/${INDEX}/token`, value: "space.5" },
        { op: "replace", path: "/revision", value: REVISION + 1 },
      ],
    }),
  );
  assert.ok(change.ok, JSON.stringify(change));
  assert.equal(change.proposal?.baseRevision, REVISION);

  const exception = checkDraft(
    root,
    KEY,
    draft({
      kind: "exception",
      contractPatch: [
        {
          op: "add",
          path: "/exceptions/-",
          value: { requirement: "padding-rendered", scenario: "checkout-default", reason: "Why." },
        },
        { op: "replace", path: "/revision", value: REVISION + 1 },
      ],
    }),
  );
  assert.ok(exception.ok, JSON.stringify(exception));
});

test("a draft is refused for each way it can be wrong", () => {
  const root = fixtureRoot();
  const guard = {
    op: "test",
    path: `/requirements/${INDEX}/id`,
    value: "padding-rendered",
  } as const;
  const bump = { op: "replace", path: "/revision", value: REVISION + 1 } as const;
  const change = (patch: NonNullable<Draft["contractPatch"]>) =>
    draft({ kind: "change-contract", contractPatch: patch });

  const cases: [string, unknown, string[]][] = [
    ["not the schema's shape", { ...draft(), kind: "rewrite-everything" }, ["schema/enum"]],
    ["an extra field", { ...draft(), approve: true }, ["schema/additionalProperties"]],
    [
      "another finding",
      draft({ findingKey: "plan-card/features-max/checkout-default/max-count" }),
      ["draft/wrong-finding"],
    ],
    ["a stale revision", draft({ baseRevision: REVISION - 1 }), ["draft/stale-base"]],
    [
      "no evidence",
      draft({ evidenceRefs: [] }),
      ["draft/no-evidence", "draft/evidence-misses-finding"],
    ],
    [
      "evidence that is not in a bundle",
      draft({ evidenceRefs: [REF, `${RUN}#padding-rendered/made-up/style-equals-token`] }),
      ["draft/unknown-evidence"],
    ],
    [
      "evidence from a run that never happened",
      draft({ evidenceRefs: [REF, REF.replace("5a5a5a5", "0000000")] }),
      ["draft/unknown-evidence"],
    ],
    [
      "evidence that leaves out the finding",
      draft({ evidenceRefs: [OTHER] }),
      ["draft/evidence-misses-finding"],
    ],
    ["confidence out of range", draft({ confidence: 7 }), ["draft/confidence"]],
    ["empty text", draft({ summary: " " }), ["draft/empty-text"]],
    ["a patch on a fix-code draft", draft({ contractPatch: [bump] }), ["draft/unexpected-patch"]],
    ["no patch on a change", draft({ kind: "change-contract" }), ["draft/no-patch"]],
    [
      "a patch with no guard",
      change([{ op: "replace", path: `/requirements/${INDEX}/token`, value: "space.5" }, bump]),
      ["draft/patch-unguarded"],
    ],
    [
      "a patch on another requirement",
      change([
        guard,
        { op: "replace", path: `/requirements/${INDEX + 1}/token`, value: "space.5" },
        bump,
      ]),
      ["draft/patch-out-of-bounds"],
    ],
    [
      "a patch on the owners",
      change([guard, { op: "replace", path: "/owners/appearance", value: ["mallory"] }, bump]),
      ["draft/patch-out-of-bounds"],
    ],
    [
      "a patch that renames the requirement",
      change([guard, { op: "replace", path: `/requirements/${INDEX}/id`, value: "x" }, bump]),
      ["draft/patch-out-of-bounds"],
    ],
    [
      "a patch that removes the requirement",
      change([guard, { op: "remove", path: `/requirements/${INDEX}` }, bump]),
      ["draft/patch-out-of-bounds"],
    ],
    [
      "a patch that skips the revision",
      change([guard, { op: "replace", path: `/requirements/${INDEX}/token`, value: "space.5" }]),
      ["proposal/revision"],
    ],
    [
      "a patch naming a token that does not exist",
      change([
        guard,
        { op: "replace", path: `/requirements/${INDEX}/token`, value: "space.999" },
        bump,
      ]),
      ["contract/unknown-token"],
    ],
    [
      "an exception for another scenario",
      draft({
        kind: "exception",
        contractPatch: [
          {
            op: "add",
            path: "/exceptions/-",
            value: { requirement: "padding-rendered", scenario: "checkout-long-list", reason: "x" },
          },
          bump,
        ],
      }),
      ["draft/patch-out-of-bounds"],
    ],
  ];
  for (const [name, value, expected] of cases) {
    assert.deepEqual(codes(root, value), expected, name);
  }
  assert.deepEqual(codes(root, "not an object"), ["schema/type"]);
});

test("the pull request text says it is an agent's read, and links each piece of evidence", () => {
  const root = fixtureRoot();
  const body = draftBody(root, draft({ evidenceRefs: [REF, OTHER] }), { owner: "o", repo: "r" });
  assert.match(body, /^> \*\*This is an agent's read, not a measurement and not a decision\.\*\*/);
  assert.match(
    body,
    /\*\*Kind:\*\* fix-code · \*\*Confidence:\*\* 0\.8 · \*\*Base revision:\*\* \d+/,
  );
  assert.ok(
    body.includes(
      `- \`padding-rendered/checkout-default/style-equals-token\` in scan [\`${RUN}\`](https://github.com/o/r/blob/seam-bundles/seam-bundles/2026/12/14/${RUN}.json): expected \`24px\`, observed \`20px\` (fail)`,
    ),
  );
  assert.ok(body.includes("expected `24px`, observed `24px` (pass)"));
  assert.ok(draftBody(root, draft()).includes(`in scan \`${RUN}\``));
});

const revisionBump = { op: "replace", path: "/revision", value: REVISION + 1 } as const;
const entry = {
  requirement: "padding-rendered",
  scenario: "checkout-default",
  reason: "Temporary",
};

test("an exception can create a missing list but cannot replace existing exceptions", () => {
  const root = fixtureRoot();
  const create = draft({
    kind: "exception",
    contractPatch: [{ op: "add", path: "/exceptions", value: [entry] }, revisionBump],
  });
  const path = join(root, ".seam/contracts/plan-card.json");
  const contract = structuredClone(signed);
  contract.exceptions = [
    { requirement: "features-max", scenario: "checkout-long-list", reason: "Fixture" },
  ];
  writeFileSync(path, JSON.stringify(contract));
  assert.deepEqual(codes(root, create), ["draft/patch-out-of-bounds"]);
  delete contract.exceptions;
  writeFileSync(path, JSON.stringify(contract));
  assert.deepEqual(codes(root, create), []);
});

test("a draft must make exactly one substantive change", () => {
  const root = fixtureRoot();
  const append = { op: "add", path: "/exceptions/-", value: entry } as const;
  for (const contractPatch of [[revisionBump], [append, append, revisionBump]]) {
    assert.deepEqual(codes(root, draft({ kind: "exception", contractPatch })), [
      "draft/exception-count",
    ]);
  }
  const guard = {
    op: "test",
    path: `/requirements/${INDEX}/id`,
    value: "padding-rendered",
  } as const;
  const same = {
    op: "replace",
    path: `/requirements/${INDEX}/token`,
    value: signed.requirements[INDEX].token,
  } as const;
  for (const contractPatch of [
    [guard, revisionBump],
    [guard, same, revisionBump],
  ]) {
    assert.deepEqual(codes(root, draft({ kind: "change-contract", contractPatch })), [
      "draft/patch-empty",
    ]);
  }
});

test("a passing observation alone cannot justify an exception", () => {
  const key = KEY.replace("checkout-default", "checkout-long-list");
  const answer = draft({
    findingKey: key,
    kind: "exception",
    evidenceRefs: [OTHER],
    contractPatch: [
      { op: "add", path: "/exceptions/-", value: { ...entry, scenario: "checkout-long-list" } },
      revisionBump,
    ],
  });
  assert.deepEqual(codes(fixtureRoot(), answer, key), ["draft/unknown-finding"]);
});

test("rechecking a saved draft requires the latest failure and rejects a later pass", () => {
  const root = fixtureRoot();
  const dir = join(root, "seam-bundles");
  const bundle: Bundle = JSON.parse(readFileSync(join(dir, `${RUN}.json`), "utf8"));
  const observation = bundle.observations[0];
  assert.ok(observation);
  function record(run: string) {
    writeFileSync(join(dir, `${run}.json`), JSON.stringify({ ...bundle, run }));
    assert.ok(rebuildIndex(join(root, "seam.db"), dir).ok);
  }
  const newer = RUN.replace("2245", "2246");
  record(newer);
  assert.deepEqual(codes(root, draft()), ["draft/evidence-misses-finding"]);
  const current = draft({ evidenceRefs: [REF.replace(RUN, newer), OTHER] });
  assert.deepEqual(codes(root, current), []);
  observation.outcome = "pass";
  observation.observed = observation.expected;
  record(RUN.replace("2245", "2247"));
  assert.deepEqual(codes(root, current), ["draft/not-open"]);
});
