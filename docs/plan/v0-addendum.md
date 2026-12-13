# v0 addendum

This page fixes the definitions an agent needs to build v0 without making product decisions alone. Justin confirmed the defaults below on 2026-12-11. The pilot is the one decision still open.

## Six decisions

| Question | Default for v0 |
| --- | --- |
| What does v0 test? | Whether an approved contract makes a design and code disagreement easier to understand, decide and verify. Contract inference waits. |
| Which pilot? | Open. Needs one repo, one component with a token rule and a second state, one design reference, a deployed test environment and named reviewers. Please make a few recommendations. |
| What holds approved intent? | The merged contract. Code and design files are evidence. |
| What does Sign mean? | Final approval of a finished revision. Merging makes it current. Contract and code may change in one pull request. |
| What do assertions cover? | Only the scenarios the contract lists. A token rule signs the binding, and each scan records the resolved value. |
| What closes a finding? | A rescan that passes, recorded in a kept scan bundle. Opening a fix does not close it. |

## States

| Thing | States |
| --- | --- |
| Proposal | proposed, ready for review, approved and merged, declined |
| Finding | open, decided, change pending, verified. Also closed as measurement error or scoped exception, with a reason. |
| Deployment | pending rollout while production runs an older build than the current contract, then verified |

## Three files

### Contract

Hand-written for v0. It holds requirements only. The first requirement is one the sample code breaks, since the code uses a raw 20px.

```json
{
  "id": "plan-card",
  "revision": 1,
  "source": {
    "code": "app/components/PlanCard.tsx#PlanCard",
    "design": { "ref": "<design reference URL>", "revision": "<id>" },
    "tokens": "tokens/tokens.json"
  },
  "owners": {
    "appearance": ["<github login>"],
    "behavior": ["<github login>"],
    "accessibility": ["<github login>"]
  },
  "scenarios": ["checkout-default", "checkout-long-list"],
  "outOfScope": ["compact density", "dark theme"],
  "requirements": [
    { "id": "padding", "part": "root", "property": "padding",
      "token": "space.6", "checks": ["binding", "rendered"] },
    { "id": "price-largest", "rule": "fontSize(price) > fontSize(title, features, action)",
      "checks": ["rendered"] },
    { "id": "features-max", "part": "features", "rule": "count(items) <= 6",
      "checks": ["rendered"] },
    { "id": "target-size", "part": "action", "rule": "target >= 44x44",
      "policy": "seam", "checks": ["rendered"] },
    { "id": "keyboard-and-screen-reader", "rule": "plan can be chosen by keyboard and is announced with tier and price",
      "checks": ["manual"] }
  ]
}
```

### Scenario list

Each scenario says where to find the component and how to put it in the intended state.

```json
[
  { "id": "checkout-default", "route": "/checkout",
    "locator": "[data-seam='plan-card'][data-tier='pro']",
    "state": "default", "fixture": "fixtures/plans.json",
    "viewport": "1280x800", "theme": "light" },
  { "id": "checkout-long-list", "route": "/checkout",
    "locator": "[data-seam='plan-card'][data-tier='team']",
    "state": "default", "fixture": "fixtures/plans-long.json",
    "viewport": "390x844", "theme": "light" }
]
```

### Scan bundle

One file per run, written the same way by hosted CI, the Spark and local runs. This one shows a raw value caught twice and a scenario that could not run.

```json
{
  "run": "2026-12-11T09:15Z-ci-482",
  "runner": "hosted",
  "scanner": "0.1.0",
  "inputs": {
    "build": "4f2c1a",
    "environment": "staging",
    "contract": { "id": "plan-card", "revision": 1 },
    "tokens": "a91c3e"
  },
  "coverage": {
    "checked": ["checkout-default"],
    "notChecked": [
      { "scenario": "checkout-long-list", "reason": "fixture missing" }
    ]
  },
  "observations": [
    { "requirement": "padding", "scenario": "checkout-default", "check": "binding",
      "expected": "space.6", "observed": "literal 20px", "outcome": "fail",
      "evidence": "app/components/PlanCard.tsx:14" },
    { "requirement": "padding", "scenario": "checkout-default", "check": "rendered",
      "expected": "24px", "observed": "20px", "outcome": "fail",
      "evidence": "artifacts/checkout-default.png" },
    { "requirement": "target-size", "scenario": "checkout-default", "check": "rendered",
      "expected": ">= 44x44", "observed": "272x44", "outcome": "pass" }
  ]
}
```

A proposal is a pull request and a decision is a review, so neither needs a file of its own.

Owners are listed by concern: appearance, behavior and accessibility. The technical build plan replaces the free-text `rule` strings in the contract above with typed assertion kinds, and its phase P2 holds the list.

## What each first screen needs

| Screen | Reads | First action |
| --- | --- | --- |
| Lenses | One mapped component, its requirements, source links and latest observations | Inspect evidence, propose a requirement change |
| Contract | Candidate diff, base revision, required reviewers, linked checks | Approve, decline or ask for a revision |
| Drift | Expected and observed values, scenario, build, finding state, linked fix | Choose a path, see the later verification |
| Ledger | Decisions, pull request and review links, runs, verification results | See why the current state exists |

The CLI, CI, UI and MCP server share one contract loader, one validator, one scan-bundle format and one signatures policy.

## Acceptance cases

- [ ] A contract is approved without copying it from a scan.
- [ ] A changed spacing value is caught by the rendered check, with its evidence.
- [ ] A token swapped for an equal literal is caught by the binding check only.
- [ ] An allowed variant passes and is not reported as drift.
- [ ] A scenario that cannot run is reported as not checked.
- [ ] The model drafts one proposal with linked evidence, and declining it works.
- [ ] A fix is approved, merged, deployed and rescanned, and the finding closes only after the rescan.
- [ ] The app is reopened and the decision and its evidence are still there.
