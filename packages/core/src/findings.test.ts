import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bundle, Observation } from "./bundle.ts";
import type { Contract } from "./contract.ts";
import { deriveFindings, type FindingContext, findingKey, summariseFindings } from "./findings.ts";
import { findingTrailers, parseGitHubRemote } from "./github.ts";

const sha = (seed: string) => seed.padEnd(40, "0");
const KEY = "plan-card/padding-rendered/checkout-default/style-equals-token";

function observation(
  outcome: Observation["outcome"],
  overrides: Partial<Observation> = {},
): Observation {
  return {
    contract: "plan-card",
    requirement: "padding-rendered",
    scenario: "checkout-default",
    check: "style-equals-token",
    expected: "24px",
    observed: outcome === "pass" ? "24px" : "20px",
    outcome,
    ...(outcome === "fail" ? { evidence: "shot.png" } : {}),
    ...overrides,
  };
}

/** A bundle for minute `n` of one hour, so later numbers are later runs. */
function bundle(n: number, observations: Observation[], build = sha("aaaaaaa")): Bundle {
  const minute = String(n).padStart(2, "0");
  return {
    run: `20261213T22${minute}00000Z-local-${build.slice(0, 7)}`,
    runner: "local",
    scanner: "0.1.0",
    inputs: {
      target: "http://127.0.0.1:4173",
      build,
      contracts: [{ id: "plan-card", revision: 2, commit: build, tokens: "7cb1cdf156c3" }],
    },
    coverage: { checked: [...new Set(observations.map((o) => o.scenario))], notChecked: [] },
    observations,
  };
}

const contract = (exceptions: Contract["exceptions"] = []): Contract => ({
  id: "plan-card",
  revision: 2,
  source: { code: "a", tokens: "b" },
  owners: { appearance: ["a"], behavior: ["a"], accessibility: ["a"] },
  scenarios: ["checkout-default", "checkout-long-list"],
  requirements: [
    {
      id: "padding-rendered",
      kind: "style-equals-token",
      part: "root",
      property: "padding",
      token: "space.6",
    },
  ],
  exceptions,
});

const nothing: FindingContext = { pullRequests: [], contracts: [contract()], dismissed: [] };
const pull = (number: number, body: string) => ({
  number,
  url: `https://github.com/justiny/seam/pull/${number}`,
  body,
});

function states(bundles: Bundle[], context: Partial<FindingContext> = {}): string[] {
  return deriveFindings(summariseFindings(bundles), { ...nothing, ...context }).map(
    (f) => `${f.state} ${f.key}`,
  );
}

test("a key is contract, requirement, scenario and check", () => {
  assert.equal(findingKey(observation("fail")), KEY);
});

test("a requirement that has only ever passed is not a finding", () => {
  assert.deepEqual(summariseFindings([bundle(1, [observation("pass")])]), []);
  assert.deepEqual(summariseFindings([]), []);
});

test("a failing observation is an open finding with its evidence", () => {
  const [record] = summariseFindings([bundle(1, [observation("fail")])]);
  assert.deepEqual(record, {
    key: KEY,
    contract: "plan-card",
    requirement: "padding-rendered",
    scenario: "checkout-default",
    check: "style-equals-token",
    firstFailedRun: "20261213T220100000Z-local-aaaaaaa",
    failed: {
      run: "20261213T220100000Z-local-aaaaaaa",
      build: sha("aaaaaaa"),
      contractRevision: 2,
      expected: "24px",
      observed: "20px",
      evidence: "shot.png",
    },
    latest: { run: "20261213T220100000Z-local-aaaaaaa", build: sha("aaaaaaa"), outcome: "fail" },
  });
  assert.deepEqual(states([bundle(1, [observation("fail")])]), [`open ${KEY}`]);
});

test("bundles are read in run order, whatever order they arrive in", () => {
  const first = bundle(1, [observation("fail", { observed: "18px" })]);
  const second = bundle(2, [observation("fail", { observed: "20px" })]);
  for (const order of [
    [first, second],
    [second, first],
  ]) {
    const [record] = summariseFindings(order);
    assert.equal(record?.firstFailedRun, first.run);
    assert.equal(record?.failed.run, second.run);
    assert.equal(record?.failed.observed, "20px");
  }
});

// INV-7: a finding closes only when a later bundle passes it.
test("a later passing bundle verifies the finding, and keeps what failed", () => {
  const fixed = sha("bbbbbbb");
  const bundles = [bundle(1, [observation("fail")]), bundle(2, [observation("pass")], fixed)];
  const [finding] = deriveFindings(summariseFindings(bundles), nothing);
  assert.equal(finding?.state, "verified");
  assert.equal(finding?.failed.observed, "20px");
  assert.deepEqual(finding?.latest, { run: bundles[1]?.run, build: fixed, outcome: "pass" });
});

test("a finding that fails again after passing is open again", () => {
  const bundles = [
    bundle(1, [observation("fail")]),
    bundle(2, [observation("pass")]),
    bundle(3, [observation("fail")]),
  ];
  const [record] = summariseFindings(bundles);
  assert.equal(record?.firstFailedRun, bundles[0]?.run);
  assert.equal(record?.failed.run, bundles[2]?.run);
  assert.deepEqual(states(bundles), [`open ${KEY}`]);
});

test("a bundle that does not observe the key leaves the finding as it was", () => {
  const other = observation("pass", { scenario: "checkout-long-list" });
  assert.deepEqual(states([bundle(1, [observation("fail")]), bundle(2, [other])]), [`open ${KEY}`]);
  // "needs-person" is neither a pass nor a failure.
  const manual = observation("needs-person");
  assert.deepEqual(states([bundle(1, [observation("fail")]), bundle(2, [manual])]), [
    `open ${KEY}`,
  ]);
  assert.deepEqual(states([bundle(1, [manual])]), []);
});

// Exit check: with a pull request carrying the trailer, the finding reads change-pending.
test("an open pull request with the trailer makes the finding change-pending", () => {
  const bundles = [bundle(1, [observation("fail")])];
  const [finding] = deriveFindings(summariseFindings(bundles), {
    ...nothing,
    pullRequests: [pull(7, `Fix the padding.\n\nSeam-Finding: ${KEY}\n`)],
  });
  assert.equal(finding?.state, "change-pending");
  assert.deepEqual(finding?.pullRequest, {
    number: 7,
    url: "https://github.com/justiny/seam/pull/7",
  });
});

test("a pull request that names another key, or no key, changes nothing", () => {
  const bundles = [bundle(1, [observation("fail")])];
  const pullRequests = [
    pull(7, "Seam-Finding: plan-card/other/checkout-default/min-size"),
    pull(8, ""),
  ];
  assert.deepEqual(states(bundles, { pullRequests }), [`open ${KEY}`]);
});

test("opening a fix does not close a finding, and a rescan that passes does", () => {
  const pullRequests = [pull(7, `Seam-Finding: ${KEY}`)];
  const failing = [bundle(1, [observation("fail")])];
  assert.deepEqual(states(failing, { pullRequests }), [`change-pending ${KEY}`]);
  assert.deepEqual(states([...failing, bundle(2, [observation("pass")])], { pullRequests }), [
    `verified ${KEY}`,
  ]);
});

test("the lowest-numbered pull request is the one linked", () => {
  const bundles = [bundle(1, [observation("fail")])];
  const pullRequests = [pull(9, `Seam-Finding: ${KEY}`), pull(7, `Seam-Finding: ${KEY}`)];
  const [finding] = deriveFindings(summariseFindings(bundles), { ...nothing, pullRequests });
  assert.equal(finding?.pullRequest?.number, 7);
});

test("a signed exception covers its requirement, in one scenario or in all", () => {
  const long = observation("fail", { scenario: "checkout-long-list" });
  const bundles = [bundle(1, [observation("fail"), long])];
  const longKey = KEY.replace("checkout-default", "checkout-long-list");

  const everywhere = [contract([{ requirement: "padding-rendered", reason: "legacy card" }])];
  assert.deepEqual(states(bundles, { contracts: everywhere }), [
    `excepted ${KEY}`,
    `excepted ${longKey}`,
  ]);

  const scoped = [
    contract([{ requirement: "padding-rendered", scenario: "checkout-long-list", reason: "r" }]),
  ];
  assert.deepEqual(states(bundles, { contracts: scoped }), [`open ${KEY}`, `excepted ${longKey}`]);
  const [, excepted] = deriveFindings(summariseFindings(bundles), {
    ...nothing,
    contracts: scoped,
  });
  assert.equal(excepted?.reason, "r");

  const another = [
    { ...contract([{ requirement: "padding-rendered", reason: "r" }]), id: "other" },
  ];
  assert.deepEqual(states(bundles, { contracts: another }), [`open ${KEY}`, `open ${longKey}`]);
});

test("a signed dismissal marks the finding a measurement error, with its reason", () => {
  const bundles = [bundle(1, [observation("fail")])];
  const dismissed = [{ key: KEY, reason: "font had not loaded" }];
  const [finding] = deriveFindings(summariseFindings(bundles), { ...nothing, dismissed });
  assert.equal(finding?.state, "dismissed");
  assert.equal(finding?.reason, "font had not loaded");
});

test("precedence: verified, then dismissed, then excepted, then change-pending, then open", () => {
  const failing = [bundle(1, [observation("fail")])];
  const everything: FindingContext = {
    pullRequests: [pull(7, `Seam-Finding: ${KEY}`)],
    contracts: [contract([{ requirement: "padding-rendered", reason: "r" }])],
    dismissed: [{ key: KEY, reason: "r" }],
  };
  assert.deepEqual(states(failing, everything), [`dismissed ${KEY}`]);
  assert.deepEqual(states(failing, { ...everything, dismissed: [] }), [`excepted ${KEY}`]);
  assert.deepEqual(states(failing, { ...everything, dismissed: [], contracts: [contract()] }), [
    `change-pending ${KEY}`,
  ]);
  assert.deepEqual(states([...failing, bundle(2, [observation("pass")])], everything), [
    `verified ${KEY}`,
  ]);
});

test("findings come back sorted by key", () => {
  const b = observation("fail", { requirement: "b" });
  const a = observation("fail", { requirement: "a" });
  assert.deepEqual(
    summariseFindings([bundle(1, [b, a])]).map((r) => r.requirement),
    ["a", "b"],
  );
});

test("trailers are read one per line, and only whole lines count", () => {
  assert.deepEqual(
    findingTrailers(`Intro\n\nSeam-Finding: a/b/c/d\r\nSeam-Finding:   e/f/g/h  \n`),
    ["a/b/c/d", "e/f/g/h"],
  );
  assert.deepEqual(
    findingTrailers("see Seam-Finding: a/b/c/d\n  Seam-Finding: x\nSeam-Finding:"),
    [],
  );
});

test("a GitHub remote is read in https and ssh form", () => {
  const expected = { owner: "justiny", repo: "seam" };
  assert.deepEqual(parseGitHubRemote("https://github.com/justiny/seam.git\n"), expected);
  assert.deepEqual(parseGitHubRemote("https://github.com/justiny/seam"), expected);
  assert.deepEqual(parseGitHubRemote("git@github.com:justiny/seam.git"), expected);
  assert.equal(parseGitHubRemote("https://example.com/justiny/seam.git"), undefined);
});
