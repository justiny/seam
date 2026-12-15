import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contract } from "./contract.ts";
import type { Owners } from "./owners.ts";
import {
  evaluate,
  groupStatus,
  type Person,
  type Review,
  type SignaturesInput,
  signingRight,
} from "./signatures.ts";

const HEAD = "b".repeat(40);
const OLD = "a".repeat(40);
const CONTRACT = ".seam/contracts/plan-card.json";

const contract = (owners: Contract["owners"]): Contract => ({
  id: "plan-card",
  revision: 1,
  source: { code: "card.ts", tokens: "tokens.json" },
  owners,
  scenarios: ["s"],
  requirements: [{ id: "by-hand", kind: "manual", statement: "Works." }],
});

const team = { appearance: ["ana"], behavior: ["ben"], accessibility: ["cy"] };
const teamOwners: Owners = { allowOverlap: false, owners: team };
const person = (login: string, bot = false): Person => ({ login, bot });
const approve = (login: string, commitId = HEAD, bot = false): Review => ({
  login,
  bot,
  state: "APPROVED",
  commitId,
});

function run(overrides: Partial<SignaturesInput>) {
  const result = evaluate({
    baseContracts: [{ path: CONTRACT, contract: contract(team) }],
    baseOwners: teamOwners,
    changedFiles: [CONTRACT],
    reviews: [],
    author: person("dev"),
    headSha: HEAD,
    ...overrides,
  });
  return `${result.satisfied ? "satisfied" : "missing"}: ${result.missingGroups.join(", ") || "-"}`;
}

const all = [approve("ana"), approve("ben"), approve("cy")];
const default_ = { appearance: ["dee"], behavior: ["eli"], accessibility: ["fay"] };
const solo = { appearance: ["sam"], behavior: ["sam"], accessibility: ["sam"] };

// One row per case: [name, rule, input, expected]. Every rule S1 to S7 appears.
const table: [string, string, Partial<SignaturesInput>, string][] = [
  ["nothing under .seam/ changed", "—", { changedFiles: ["src/card.css"] }, "satisfied: -"],
  ["no reviews at all", "S2", {}, "missing: appearance, behavior, accessibility"],
  ["one group approved", "S2", { reviews: [approve("ana")] }, "missing: behavior, accessibility"],
  ["every group approved", "S2", { reviews: all }, "satisfied: -"],
  [
    "an approval from someone who is not an owner",
    "S2",
    { reviews: [...all.slice(1), approve("zed")] },
    "missing: appearance",
  ],
  [
    "logins match whatever their case",
    "S2",
    { reviews: [approve("ANA"), ...all.slice(1)] },
    "satisfied: -",
  ],
  [
    "an approval for an earlier commit",
    "S3",
    { reviews: [approve("ana", OLD), approve("ben"), approve("cy")] },
    "missing: appearance",
  ],
  [
    "a push after approval: every approval is stale",
    "S3",
    { reviews: all.map((r) => ({ ...r, commitId: OLD })) },
    "missing: appearance, behavior, accessibility",
  ],
  [
    "a stale approval renewed on the head",
    "S3",
    { reviews: [approve("ana", OLD), approve("ben"), approve("cy"), approve("ana")] },
    "satisfied: -",
  ],
  [
    "an approval later changed to changes requested",
    "S2",
    { reviews: [...all, { ...approve("cy"), state: "CHANGES_REQUESTED" }] },
    "missing: accessibility",
  ],
  [
    "an approval later dismissed",
    "S2",
    { reviews: [...all, { ...approve("ben"), state: "DISMISSED" }] },
    "missing: behavior",
  ],
  [
    "a comment after an approval does not withdraw it",
    "S2",
    { reviews: [...all, { ...approve("ana"), state: "COMMENTED" }] },
    "satisfied: -",
  ],
  [
    "an author who is an owner counts for their own group",
    "S4",
    { author: person("ana"), reviews: [approve("ben"), approve("cy")] },
    "satisfied: -",
  ],
  [
    "an author who is an owner still needs the other groups",
    "S4",
    { author: person("ana") },
    "missing: behavior, accessibility",
  ],
  [
    "a bot author counts for no group, even when listed",
    "S5",
    { author: person("ana", true), reviews: [approve("ben"), approve("cy")] },
    "missing: appearance",
  ],
  [
    "an approval from a bot account is ignored, even when listed",
    "S5",
    { reviews: [approve("ana", HEAD, true), approve("ben"), approve("cy")] },
    "missing: appearance",
  ],
  [
    "a new contract takes its owners from the base owners file",
    "S1",
    {
      baseOwners: { allowOverlap: false, owners: default_ },
      changedFiles: [".seam/contracts/new-card.json"],
      reviews: [approve("dee"), approve("eli"), approve("fay")],
    },
    "satisfied: -",
  ],
  [
    "a new contract is not signed by another contract's owners",
    "S1",
    {
      baseOwners: { allowOverlap: false, owners: default_ },
      changedFiles: [".seam/contracts/new-card.json"],
      reviews: all,
    },
    "missing: appearance, behavior, accessibility",
  ],
  [
    "a new contract with no owners file on the base cannot be signed",
    "S1",
    { baseOwners: undefined, changedFiles: [".seam/contracts/new-card.json"], reviews: all },
    "missing: appearance, behavior, accessibility",
  ],
  [
    "the scenario list is signed by the base owners file",
    "S1",
    {
      baseOwners: { allowOverlap: false, owners: default_ },
      changedFiles: [".seam/scenarios.json"],
      reviews: [approve("dee"), approve("eli")],
    },
    "missing: accessibility",
  ],
  [
    "an attestation is signed by its contract's owners",
    "S1",
    { changedFiles: [".seam/attestations/plan-card/by-hand.json"], reviews: all },
    "satisfied: -",
  ],
  [
    "a contract and the scenario list need both sets of owners",
    "S1",
    {
      baseOwners: { allowOverlap: false, owners: default_ },
      changedFiles: [CONTRACT, ".seam/scenarios.json"],
      reviews: all,
    },
    "missing: appearance, behavior, accessibility",
  ],
  [
    // The pull request replaces the owners with its author. The base owners still decide.
    "a change to owners needs the owners on the base branch",
    "S6",
    { author: person("mallory"), reviews: [approve("mallory2")] },
    "missing: appearance, behavior, accessibility",
  ],
  [
    "a change to the owners file needs the owners it names on the base branch",
    "S6",
    {
      baseOwners: { allowOverlap: false, owners: default_ },
      changedFiles: [".seam/owners.json"],
      author: person("mallory"),
      reviews: all,
    },
    "missing: appearance, behavior, accessibility",
  ],
  [
    "one person in every group cannot sign alone when overlap is off",
    "S7",
    {
      baseContracts: [{ path: CONTRACT, contract: contract(solo) }],
      author: person("sam"),
    },
    "missing: behavior, accessibility",
  ],
  [
    "one person in every group signs alone when overlap is on",
    "S7",
    {
      baseContracts: [{ path: CONTRACT, contract: contract(solo) }],
      baseOwners: { allowOverlap: true, owners: solo },
      author: person("sam"),
    },
    "satisfied: -",
  ],
  [
    "overlap off: two people cannot cover three groups",
    "S7",
    {
      baseContracts: [
        {
          path: CONTRACT,
          contract: contract({
            appearance: ["ana", "ben"],
            behavior: ["ana", "ben"],
            accessibility: ["ana", "ben"],
          }),
        },
      ],
      reviews: [approve("ana"), approve("ben")],
    },
    "missing: accessibility",
  ],
  [
    "overlap off: people are assigned so that every group is covered when it can be",
    "S7",
    {
      baseContracts: [
        {
          path: CONTRACT,
          contract: contract({
            appearance: ["ana", "ben"],
            behavior: ["ana"],
            accessibility: ["ben", "cy"],
          }),
        },
      ],
      reviews: all,
    },
    "satisfied: -",
  ],
  [
    "with no owners file overlap is off",
    "S7",
    {
      baseContracts: [{ path: CONTRACT, contract: contract(solo) }],
      baseOwners: undefined,
      author: person("sam"),
    },
    "missing: behavior, accessibility",
  ],
];

for (const [name, rule, input, expected] of table) {
  test(`${rule}: ${name}`, () => {
    assert.equal(run(input), expected);
  });
}

test("the table covers every rule", () => {
  const rules = new Set(table.map(([, rule]) => rule));
  for (const rule of ["S1", "S2", "S3", "S4", "S5", "S6", "S7"]) assert.ok(rules.has(rule), rule);
  assert.ok(table.length >= 12);
});

test("the reasons say who is needed, and why an approval did not count", () => {
  const result = evaluate({
    baseContracts: [{ path: CONTRACT, contract: contract(team) }],
    baseOwners: teamOwners,
    changedFiles: [CONTRACT],
    reviews: [approve("ana", OLD), approve("ben", HEAD, true)],
    author: person("dev"),
    headSha: HEAD,
  });
  assert.deepEqual(result.reasons, [
    "The approval from ana is stale: it was for an earlier commit than the current head.",
    "The approval from ben is ignored: it is a bot account.",
    "appearance (owners from contract plan-card) needs an approval from ana.",
    "behavior (owners from contract plan-card) needs an approval from ben.",
    "accessibility (owners from contract plan-card) needs an approval from cy.",
  ]);
});

const input = (overrides: Partial<SignaturesInput> = {}): SignaturesInput => ({
  baseContracts: [{ path: CONTRACT, contract: contract(team) }],
  baseOwners: teamOwners,
  changedFiles: [CONTRACT],
  reviews: [],
  author: person("dev"),
  headSha: HEAD,
  ...overrides,
});

test("each group's status names its owners and who has signed, and agrees with evaluate", () => {
  const some = input({ reviews: [approve("ana"), approve("ben", OLD), approve("zed")] });
  assert.deepEqual(groupStatus(some), [
    { group: "appearance", owners: ["ana"], signedBy: ["ana"], missing: false },
    // A signature on an older commit does not count, and neither does a stranger's.
    { group: "behavior", owners: ["ben"], signedBy: [], missing: true },
    { group: "accessibility", owners: ["cy"], signedBy: [], missing: true },
  ]);
  // Every case in the table: the groups marked missing are exactly evaluate's.
  for (const [name, , overrides] of table) {
    const each = input(overrides);
    assert.deepEqual(
      groupStatus(each)
        .filter((group) => group.missing)
        .map((group) => group.group),
      evaluate(each).missingGroups,
      name,
    );
  }
  // An author who owns a group counts as signed for it.
  assert.deepEqual(groupStatus(input({ author: person("ana") }))[0], {
    group: "appearance",
    owners: ["ana"],
    signedBy: ["ana"],
    missing: false,
  });
});

test("only an owner who is a person and not the author may sign", () => {
  assert.deepEqual(signingRight(input(), person("ben")), { allowed: true, groups: ["behavior"] });
  assert.deepEqual(
    signingRight(
      input({ baseContracts: [{ path: CONTRACT, contract: contract(solo) }] }),
      person("sam"),
    ),
    {
      allowed: true,
      groups: ["appearance", "behavior", "accessibility"],
    },
  );
  const reason = (overrides: Partial<SignaturesInput>, who: Person) => {
    const right = signingRight(input(overrides), who);
    return right.allowed ? "allowed" : right.reason;
  };
  assert.equal(
    reason({}, person("mallory")),
    "mallory is not an owner here. The owners come from contract plan-card (appearance: ana; behavior: ben; accessibility: cy).",
  );
  assert.match(reason({}, person("ana", true)), /bot/i);
  assert.match(reason({ author: person("ana") }, person("ana")), /^ana opened this pull request\./);
  assert.match(reason({ changedFiles: ["README.md"] }, person("ana")), /\.seam/);
});

// P22: a machine account's code change, and the agents list that marks the account.

const withAgent: Owners = { ...teamOwners, agents: ["seam-bot"] };
const covered = { name: "token-swap", agent: "seam-bot", signedBy: ["ana"], unmet: [] };
const machineTable: [string, Partial<SignaturesInput>, string][] = [
  ["a person's code change needs nothing", { author: person("dev") }, "satisfied"],
  ["a machine's code change waits for an owner", {}, "waiting: ana or ben or cy"],
  [
    "GitHub's own bot type is gated without the list",
    { baseOwners: teamOwners, author: person("app[bot]", true) },
    "waiting: ana or ben or cy",
  ],
  [
    "a listed account is matched whatever its case",
    { author: person("Seam-Bot") },
    "waiting: ana or ben or cy",
  ],
  ["an unlisted user account is a person", { baseOwners: teamOwners }, "satisfied"],
  ["any one owner's approval is enough", { reviews: [approve("ben")] }, "satisfied"],
  [
    "an approval from someone else is not",
    { reviews: [approve("dev")] },
    "waiting: ana or ben or cy",
  ],
  ["a stale approval is not", { reviews: [approve("ben", OLD)] }, "waiting: ana or ben or cy"],
  [
    "another machine's approval is not",
    { baseOwners: { ...withAgent, agents: ["seam-bot", "ben"] }, reviews: [approve("ben")] },
    "waiting: ana or ben or cy",
  ],
  ["a rule that covers it satisfies it", { ruleChecks: [covered] }, "satisfied under token-swap"],
  [
    "a rule with an unmet condition does not",
    { ruleChecks: [{ ...covered, unmet: ["It adds a.css."] }] },
    "waiting: ana or ben or cy",
  ],
  [
    "a rule for another agent does not",
    { ruleChecks: [{ ...covered, agent: "other" }] },
    "waiting: ana or ben or cy",
  ],
  [
    "an approval is cited before a rule",
    { reviews: [approve("cy")], ruleChecks: [covered] },
    "satisfied",
  ],
  [
    "with no owners file nobody can approve",
    { baseOwners: undefined, author: person("app[bot]", true) },
    "waiting: ",
  ],
  ["a machine's change with no files needs nothing", { changedFiles: [] }, "satisfied"],
];

for (const [name, input, expected] of machineTable) {
  test(`machine code: ${name}`, () => {
    const result = evaluate({
      baseContracts: [{ path: CONTRACT, contract: contract(team) }],
      baseOwners: withAgent,
      changedFiles: ["src/card.css"],
      reviews: [],
      author: person("seam-bot"),
      headSha: HEAD,
      ...input,
    });
    const said = result.satisfied
      ? result.rule === undefined
        ? "satisfied"
        : `satisfied under ${result.rule.name}`
      : `waiting: ${(result.needsPerson ?? []).join(" or ")}`;
    assert.equal(said, expected);
  });
}

test("a rule never covers a change to a signed file, whoever the agent is", () => {
  const result = evaluate({
    baseContracts: [{ path: CONTRACT, contract: contract(team) }],
    baseOwners: withAgent,
    changedFiles: ["src/card.css", CONTRACT],
    reviews: [],
    author: person("seam-bot"),
    headSha: HEAD,
    ruleChecks: [covered],
  });
  assert.equal(result.satisfied, false);
  assert.equal(result.rule, undefined);
  assert.deepEqual(result.missingGroups, ["appearance", "behavior", "accessibility"]);
});

test("a listed machine account signs for no group, even when it is named an owner", () => {
  const owners = { appearance: ["seam-bot"], behavior: ["seam-bot"], accessibility: ["seam-bot"] };
  const input = {
    baseContracts: [{ path: CONTRACT, contract: contract(owners) }],
    baseOwners: { allowOverlap: true, owners, agents: ["seam-bot"] },
    changedFiles: [CONTRACT],
    reviews: [approve("seam-bot")],
    author: person("dev"),
    headSha: HEAD,
  };
  assert.equal(evaluate(input).satisfied, false);
  assert.deepEqual(signingRight(input, person("seam-bot")), {
    allowed: false,
    reason: "seam-bot is a bot account, and a bot signs for no group.",
  });
});

test("an owner may sign a machine's code change, and nobody else may", () => {
  const input = {
    baseContracts: [{ path: CONTRACT, contract: contract(team) }],
    baseOwners: withAgent,
    changedFiles: ["src/card.css"],
    author: person("seam-bot"),
  };
  assert.deepEqual(signingRight(input, person("ben")), { allowed: true, groups: ["behavior"] });
  assert.equal(signingRight(input, person("dev")).allowed, false);
  // A person's code change still has nothing to sign.
  assert.deepEqual(signingRight({ ...input, author: person("dev") }, person("ben")), {
    allowed: false,
    reason: "This pull request changes nothing under .seam/.",
  });
});
