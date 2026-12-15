import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Bundle, Observation } from "./bundle.ts";
import { loadContract } from "./contract.ts";
import { FakeGitHub, type PullRequestDetail } from "./github.ts";
import type { Owners } from "./owners.ts";
import {
  checkRules,
  loadRule,
  mergeUnderRule,
  type Rule,
  type RuleFacts,
  ruleInputs,
  ruleTrailer,
  ruleUnmet,
  validateRule,
} from "./rules.ts";
import { describeSignatures, evaluate, type Review, type SignaturesResult } from "./signatures.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const CSS = "examples/checkout/src/components/plan-card.css";
const CONTRACT = ".seam/contracts/plan-card.json";
const RULE = ".seam/rules/token-swap.json";
const HEAD = "b".repeat(40);
const BASE = "a".repeat(40);

const loaded = loadContract(join(repoRoot, CONTRACT));
assert.ok(loaded.ok);
const contract = loaded.contract;

// Acceptance case 3's fault: the token the contract names, swapped for its literal value.
const good = readFileSync(join(repoRoot, CSS), "utf8");
const TOKEN = "  padding: var(--space-6);";
const LITERAL = "  padding: 24px;";
assert.ok(good.includes(TOKEN));
assert.ok(readFileSync(join(repoRoot, "docs/pilot/case-3-fault.diff"), "utf8").includes(LITERAL));
const faulty = good.replace(TOKEN, LITERAL);

const rule: Rule = {
  name: "token-swap",
  agent: "seam-bot",
  action: "merge",
  conditions: { contract: "plan-card", change: "literal-to-token", rendered: "unchanged" },
  signedBy: ["justiny"],
};

function scan(build: string, change: Partial<Observation> = {}, tokens = "7cb1cdf156c3"): Bundle {
  return {
    run: `20261215T010000000Z-hosted-${build.slice(0, 7)}`,
    runner: "hosted",
    scanner: "0.0.0",
    inputs: {
      target: "http://127.0.0.1:4173",
      build,
      contracts: [{ id: contract.id, revision: contract.revision, commit: build, tokens }],
    },
    coverage: { checked: [...contract.scenarios], notChecked: [] },
    observations: contract.scenarios.map((scenario) => ({
      contract: contract.id,
      requirement: "padding-rendered",
      scenario,
      check: "style-equals-token",
      expected: "24px",
      observed: "24px",
      outcome: "pass",
      ...change,
    })),
  };
}

const facts = (overrides: Partial<RuleFacts> = {}): RuleFacts => ({
  contract,
  changedFiles: [CSS],
  files: [{ path: CSS, before: faulty, after: good }],
  headSha: HEAD,
  baseScan: scan(BASE),
  headScan: scan(HEAD),
  ...overrides,
});

test("the first rule is a valid rule, and a rule with anything else in it is not", () => {
  assert.deepEqual(validateRule(rule), { ok: true, rule });
  const codes = (value: unknown) => {
    const result = validateRule(value);
    return result.ok ? [] : result.errors.map((error) => `${error.code} ${error.pointer}`);
  };
  assert.deepEqual(codes({ ...rule, action: "approve" }), ["schema/enum /action"]);
  assert.deepEqual(codes({ ...rule, signedBy: [] }), ["schema/minItems /signedBy"]);
  assert.deepEqual(codes({ ...rule, conditions: { ...rule.conditions, change: "anything" } }), [
    "schema/enum /conditions/change",
  ]);
  // A rule cannot widen itself with a field the schema does not know.
  assert.deepEqual(codes({ ...rule, conditions: { ...rule.conditions, paths: ["**"] } }), [
    "schema/additionalProperties /conditions/paths",
  ]);
});

test("a rule file's name has to match the rule's name", () => {
  const dir = mkdtempSync(join(tmpdir(), "seam-rules-"));
  writeFileSync(join(dir, "token-swap.json"), JSON.stringify(rule));
  writeFileSync(join(dir, "other.json"), JSON.stringify(rule));
  assert.equal(loadRule(join(dir, "token-swap.json")).ok, true);
  const other = loadRule(join(dir, "other.json"));
  assert.deepEqual(other.ok ? [] : other.errors.map((e) => e.code), ["rule/name-mismatch"]);
});

// One row per case: what the pull request is, and the first words of why the rule does not
// cover it. An empty string means the rule covers it.
const swap = (to: string): RuleFacts["files"] => [
  { path: CSS, before: faulty, after: faulty.replace(LITERAL, to) },
];
const table: [string, Partial<RuleFacts>, string][] = [
  ["the literal becomes the token the contract names", {}, ""],
  ["the base has no such contract", { contract: undefined }, "The base branch has no contract"],
  [
    "it also changes another file",
    { changedFiles: [CSS, "examples/checkout/src/checkout.css"] },
    "It changes examples/checkout/src/checkout.css, which is not the code or a stylesheet",
  ],
  [
    "it changes a signed file",
    { changedFiles: [CSS, CONTRACT] },
    "It changes .seam/contracts/plan-card.json, and no rule covers a file under .seam/.",
  ],
  [
    "it changes the tokens file",
    { changedFiles: ["tokens/tokens.json"] },
    "It changes tokens/tokens.json",
  ],
  ["it changes nothing", { files: [{ path: CSS, before: good, after: good }] }, "It replaces no"],
  ["the literal becomes another literal", { files: swap("  padding: 32px;") }, "Line 7 of"],
  [
    "the token keeps a fallback beside it",
    { files: swap("  padding: var(--space-6, 24px);") },
    "Line 7 of",
  ],
  [
    "the token is one no binding requirement names",
    { files: swap("  padding: var(--space-4);") },
    "Line 7 of",
  ],
  [
    "a token becomes a literal",
    { files: [{ path: CSS, before: good, after: faulty }] },
    "Line 7 of",
  ],
  [
    "a second line changes too",
    {
      files: [
        { path: CSS, before: faulty, after: good.replace("display: flex;", "display: none;") },
      ],
    },
    "Line 4 of",
  ],
  [
    "a line is added",
    { files: [{ path: CSS, before: faulty, after: `${good}\n.x { color: red; }` }] },
    "It adds or removes lines",
  ],
  ["the file is new", { files: [{ path: CSS, before: undefined, after: good }] }, "It adds"],
  [
    "the file is removed",
    { files: [{ path: CSS, before: faulty, after: undefined }] },
    "It removes",
  ],
  ["the pull request has no scan yet", { headScan: undefined }, "The scan of this pull request"],
  ["nothing is deployed to compare with", { baseScan: undefined }, "There is no deployed scan"],
  ["the scan is of an earlier commit", { headScan: scan(BASE) }, "The pull request's scan is of"],
  [
    "the rendered value moved",
    { headScan: scan(HEAD, { observed: "20px", outcome: "fail" }) },
    "padding-rendered in checkout-default does not pass in both scans.",
  ],
  [
    "both scans pass with different values",
    { headScan: scan(HEAD, { observed: "1.5rem" }) },
    "padding-rendered in checkout-default rendered 24px before and 1.5rem now.",
  ],
  [
    "the deployed scan was already failing",
    { baseScan: scan(BASE, { outcome: "fail" }) },
    "padding-rendered in checkout-default does not pass in both scans.",
  ],
  ["the scans read different tokens", { headScan: scan(HEAD, {}, "000000000000") }, "The two"],
  [
    "a scan left a scenario out",
    { headScan: { ...scan(HEAD), observations: scan(HEAD).observations.slice(0, 1) } },
    "padding-rendered in checkout-long-list was not checked in both scans.",
  ],
];

test("a rule covers a literal-to-token swap that renders the same, and nothing else", () => {
  for (const [name, overrides, expected] of table) {
    const [first = ""] = ruleUnmet(rule, facts(overrides));
    assert.ok(
      expected === "" ? first === "" : first.startsWith(expected),
      `${name}: got "${first}"`,
    );
  }
});

test("a contract revision the scans did not check puts the change outside the rule", () => {
  const newer = { ...contract, revision: contract.revision + 1 };
  assert.match(ruleUnmet(rule, facts({ contract: newer }))[0] ?? "", /did not check revision/);
});

// The four exit checks, end to end against a fake GitHub.

const owners: Owners = {
  allowOverlap: true,
  owners: { appearance: ["justiny"], behavior: ["justiny"], accessibility: ["justiny"] },
  agents: ["seam-bot"],
};
// GitHub calls the machine account an ordinary user. Only the agents list marks it.
const bot = { login: "seam-bot", bot: false };
const approval = (login: string): Review => ({
  login,
  bot: false,
  state: "APPROVED",
  commitId: HEAD,
});

function pull(overrides: Partial<PullRequestDetail> = {}) {
  const github = new FakeGitHub([{ number: 7, url: "https://example.test/pull/7", body: "" }]);
  const detail: PullRequestDetail = {
    number: 7,
    title: "Fix padding-binding",
    author: bot,
    headSha: HEAD,
    changedFiles: [CSS],
    reviews: [],
    baseRef: "main",
    open: true,
    ...overrides,
  };
  github.details.set(7, detail);
  github.files.set(`main:${CSS}`, faulty);
  github.files.set(`${HEAD}:${CSS}`, good);
  github.scans.set(HEAD, scan(HEAD));
  github.viewerPerson = bot;
  return { github, detail };
}

async function decide(
  github: FakeGitHub,
  detail: PullRequestDetail,
  rules: Rule[] = [rule],
  baseOwners: Owners = owners,
): Promise<SignaturesResult> {
  const baseContracts = [{ path: CONTRACT, contract }];
  const base = { ref: "main", contracts: baseContracts, rules, scan: scan(BASE) };
  return evaluate({
    baseContracts,
    baseOwners,
    ...detail,
    ...(await ruleInputs(github, base, detail)),
  });
}

test("exit check 1: a matching bot pull request is satisfied and cites the rule", async () => {
  const { github, detail } = pull();
  const result = await decide(github, detail);
  assert.equal(result.satisfied, true);
  assert.deepEqual(result.rule, { name: "token-swap", signedBy: ["justiny"] });
  assert.equal(describeSignatures(result), "Satisfied under rule token-swap, signed by justiny.");
});

test("exit check 2: a bot pull request outside the rule still needs a person", async () => {
  const { github, detail } = pull();
  github.files.set(`${HEAD}:${CSS}`, faulty.replace(LITERAL, "  padding: 32px;"));
  const waiting = await decide(github, detail);
  assert.equal(waiting.satisfied, false);
  assert.equal(waiting.rule, undefined);
  assert.equal(describeSignatures(waiting), "Waiting for an approval from justiny.");
  assert.match(waiting.reasons.join("\n"), /Rule token-swap does not cover it: Line 7 of/);

  // An owner's approval satisfies it, and no rule is cited.
  const signed = await decide(github, { ...detail, reviews: [approval("justiny")] });
  assert.equal(signed.satisfied, true);
  assert.equal(signed.rule, undefined);
  // Someone who is not an owner does not.
  const stranger = await decide(github, { ...detail, reviews: [approval("someone-else")] });
  assert.equal(stranger.satisfied, false);
});

test("exit check 3: with the rule revoked, the same pull request is blocked", async () => {
  const { github, detail } = pull();
  const result = await decide(github, detail, []);
  assert.equal(result.satisfied, false);
  assert.match(result.reasons.join("\n"), /No rule on the base branch names seam-bot/);
});

test("the rule is read from the base branch, even when the pull request edits it", async () => {
  // The pull request rewrites the rule to name another signer, alongside its code change.
  const { github, detail } = pull({ changedFiles: [CSS, RULE] });
  github.files.set(`${HEAD}:${RULE}`, JSON.stringify({ ...rule, signedBy: ["mallory"] }));
  const result = await decide(github, detail);
  assert.equal(result.satisfied, false);
  assert.equal(result.rule, undefined);
  // It changes a signed file, so every group must sign, and the claimed signer has not.
  assert.deepEqual(result.missingGroups, ["appearance", "behavior", "accessibility"]);
  assert.match(result.reasons.join("\n"), /says mallory signed it, and mallory is not an owner/);
});

test("a rule file's signers must sign the pull request that adds it", async () => {
  const { github, detail } = pull({ author: { login: "dev", bot: false }, changedFiles: [RULE] });
  github.files.set(`${HEAD}:${RULE}`, JSON.stringify(rule));
  const team: Owners = {
    allowOverlap: true,
    owners: { appearance: ["dev"], behavior: ["dev"], accessibility: ["justiny"] },
  };
  // Every group is covered by dev and an approval the file does not need, yet justiny, whom
  // the file names as its signer, has not signed.
  const lacking = await decide(github, { ...detail, reviews: [] }, [], {
    ...team,
    owners: { appearance: ["dev"], behavior: ["dev"], accessibility: ["dev", "justiny"] },
  });
  assert.equal(lacking.satisfied, false);
  assert.deepEqual(lacking.missingGroups, []);
  assert.match(lacking.reasons.join("\n"), /says justiny signed it, and justiny has not signed/);
  const signed = await decide(github, { ...detail, reviews: [approval("justiny")] }, [], team);
  assert.equal(signed.satisfied, true);
});

test("a rule covers only its own agent, on the default branch, when listed as a machine", async () => {
  const { github, detail } = pull();
  const other = await decide(github, detail, [{ ...rule, agent: "other-bot" }]);
  assert.equal(other.satisfied, false);

  const side = await checkRules(
    github,
    { ref: "main", contracts: [{ path: CONTRACT, contract }], rules: [rule], scan: scan(BASE) },
    { ...detail, baseRef: "release" },
  );
  assert.match(side[0]?.unmet[0] ?? "", /It merges into release/);

  // An account the base branch does not list is treated as a person, as before this phase.
  const unlisted = await decide(github, detail, [rule], { ...owners, agents: [] });
  assert.deepEqual(unlisted.reasons, ["Nothing under .seam/ changed."]);
});

test("the pull request's scan is data: one that is not a valid bundle covers nothing", async () => {
  const { github, detail } = pull();
  github.scans.set(HEAD, { ...scan(HEAD), observations: "all good" });
  const result = await decide(github, detail);
  assert.equal(result.satisfied, false);
  assert.match(result.reasons.join("\n"), /The scan of this pull request could not be read yet/);
});

const checkout = mkdtempSync(join(tmpdir(), "seam-rule-history-"));
const green = [
  { name: "seam/contract", state: "success" as const },
  { name: "seam/scan", state: "success" as const },
];

test("exit check 4: the bot merges under the rule, and the merge names the rule", async () => {
  const { github, detail } = pull();
  github.commitChecks.set(HEAD, green);
  const done = await mergeUnderRule(
    github,
    detail,
    await decide(github, detail),
    rule.agent,
    checkout,
  );
  assert.deepEqual(done, {
    status: "merged",
    rule: "token-swap",
    signedBy: ["justiny"],
    commit: "merge-7",
  });
  const [merge] = github.merges;
  assert.equal(merge?.sha, HEAD);
  assert.equal(ruleTrailer(merge?.message ?? ""), "token-swap");
  assert.match(merge?.message ?? "", /^Seam-Rule-Signed-By: justiny$/m);
});

test("the bot does not merge without a rule, a green scan, or its own name on the rule", async () => {
  const refusal = async (
    change: (made: ReturnType<typeof pull>) => void,
    rules: Rule[] = [rule],
    reviews: Review[] = [],
  ) => {
    const made = pull({ reviews });
    made.github.commitChecks.set(HEAD, green);
    change(made);
    const result = await decide(made.github, made.detail, rules);
    const done = await mergeUnderRule(made.github, made.detail, result, rules[0]?.agent, checkout);
    assert.equal(made.github.merges.length, 0);
    return done.status === "refused" ? done.reasons.join(" ") : "merged";
  };
  assert.match(await refusal(() => {}, []), /needs an approval from justiny/);
  assert.match(
    await refusal(() => {}, [rule], [approval("justiny")]),
    /People signed this pull request/,
  );
  assert.match(
    await refusal(({ github }) => github.commitChecks.set(HEAD, green.slice(0, 1))),
    /seam\/scan has not passed/,
  );
  assert.match(
    await refusal(({ github }) => {
      github.viewerPerson = { login: "justiny", bot: false };
    }),
    /lets seam-bot merge. This token belongs to justiny/,
  );
  assert.match(
    await refusal(({ detail }) => {
      detail.open = false;
    }),
    /no longer open/,
  );
});

test("a forged status changes nothing: the merge is decided from the policy alone", async () => {
  const { github, detail } = pull();
  github.files.set(`${HEAD}:${CSS}`, faulty.replace(LITERAL, "  padding: 32px;"));
  github.commitChecks.set(HEAD, [...green, { name: "seam/signatures", state: "success" }]);
  const done = await mergeUnderRule(
    github,
    detail,
    await decide(github, detail),
    rule.agent,
    checkout,
  );
  assert.equal(done.status, "refused");
  assert.equal(github.merges.length, 0);
});

test("a swap must affect the measured selector and property, with a matching binding", () => {
  const swapFile = (before: string, after: string, path = CSS) =>
    facts({ changedFiles: [path], files: [{ path, before, after }] });
  const cases = [
    swapFile(
      faulty.replace(LITERAL, "  margin: 24px;"),
      good.replace(TOKEN, "  margin: var(--space-6);"),
    ),
    swapFile(".price { padding: 24px; }", ".price { padding: var(--space-6); }"),
    swapFile("/* padding: 24px; */", "/* padding: var(--space-6); */"),
    swapFile(
      'const label = "24px";',
      'const label = "var(--space-6)";',
      contract.source.code.split("#")[0],
    ),
    swapFile(
      faulty.replace(LITERAL, "  padding: 24px 8px;"),
      good.replace(TOKEN, "  padding: var(--space-6) 8px;"),
    ),
    facts({
      contract: {
        ...contract,
        requirements: contract.requirements.map((r) =>
          r.kind === "style-equals-token" ? { ...r, part: "title" } : r,
        ),
      },
    }),
  ];
  for (const candidate of cases) {
    assert.ok(ruleUnmet(rule, candidate).length > 0, candidate.files[0]?.after);
  }
});

test("the rendered comparison needs one matching check from each scan", () => {
  const repeated = scan(HEAD);
  repeated.observations.push(...scan(HEAD, { outcome: "fail" }).observations);
  for (const headScan of [scan(HEAD, { check: "manual" }), repeated]) {
    assert.ok(ruleUnmet(rule, facts({ headScan })).length > 0);
  }
});

test("an unknown target branch cannot establish that the rule applies", async () => {
  const { github, detail } = pull();
  delete detail.baseRef;
  assert.equal((await decide(github, detail)).satisfied, false);
});

test("a conflicting required check leaves the merge to a person", async () => {
  const { github, detail } = pull();
  for (const state of ["failure", "pending"] as const) {
    github.commitChecks.set(HEAD, [...green, { name: "seam/scan", state }]);
    const result = await mergeUnderRule(
      github,
      detail,
      await decide(github, detail),
      rule.agent,
      checkout,
    );
    assert.equal(result.status, "refused");
    assert.equal(github.merges.length, 0);
  }
});

test("a matching login cannot delegate as a different account or a missing head", async () => {
  const { github, detail } = pull();
  github.commitChecks.set(HEAD, green);
  detail.author = { ...detail.author, id: 42 };
  github.viewerPerson = { ...detail.author, id: 99 };
  const result = await decide(github, detail);
  assert.equal(
    (await mergeUnderRule(github, detail, result, rule.agent, checkout)).status,
    "refused",
  );
  github.viewerPerson = detail.author;
  github.recentPullRequests = async () => [];
  assert.equal(
    (await mergeUnderRule(github, detail, result, rule.agent, checkout)).status,
    "refused",
  );
  assert.deepEqual(github.merges, []);
});
