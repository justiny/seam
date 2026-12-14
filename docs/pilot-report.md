# Seam v0 pilot report

Date: 2026-12-14
Phase: P19, the acceptance run
Status: written by Claude from the run below. **Justin has not reviewed it yet.**

## The question

v0 set out to test one thing: whether an approved contract makes a disagreement between design and code easier to understand, decide and verify.

## The short answer

On the fixture, yes for *understand* and *verify*, and only partly for *decide*.

- **Understand.** Every disagreement arrived as one line: the requirement, the scenario, what the contract expects, what a script observed, and a pointer to the evidence. Two different checks told two different stories about the same padding, and that difference was the useful part.
- **Verify.** A finding closed only when a later scan of the deployed build passed. Merging the fix did not close it. The history rebuilt itself from files on a fresh clone.
- **Decide.** The deciding steps work against a stand-in GitHub. They have not been exercised for real, because the pilot has one person and one account. One person cannot disagree with themselves, so the pilot says little about review friction.

Seven of the eight cases pass. One passes in part and carries a written reason.

## The eight cases

The fixture is the checkout example in `examples/checkout`. Its contract is `.seam/contracts/plan-card.json`, at revision 4. Cases 2 to 6 ran on 2026-12-14 in throwaway copies of `main` at commit `3d34a38`, each with one fault put in by hand. Nothing in those copies was committed or pushed. Cases 1 and 7 use the repo's real history. Case 8 used a fresh clone.

Every scan in cases 2 to 5 ran the same two commands, after building and serving the copy locally:

```
npx seam scan --target http://127.0.0.1:<port> --out seam-bundles --runner local
npx seam gate seam-bundles
```

| # | Case | Result |
| --- | --- | --- |
| 1 | A contract is approved without copying it from a scan | Pass |
| 2 | A changed spacing value is caught by the rendered check, with its evidence | Pass |
| 3 | A token swapped for an equal literal is caught by the binding check only | Pass |
| 4 | An allowed variant passes and is not reported as drift | Pass, under the reading given below |
| 5 | A scenario that cannot run is reported as not checked | Pass |
| 6 | The model drafts one proposal with linked evidence, and declining it works | Part. Drafting passes. Declining passes only against a stand-in GitHub |
| 7 | A fix is approved, merged, deployed and rescanned, and the finding closes only after the rescan | Pass |
| 8 | The app is reopened and the decision and its evidence are still there | Pass |

### Case 1. A contract is approved without copying it from a scan

**Pass.**

The contract was written by hand and merged in [pull request 1](https://github.com/justiny/seam/pull/1) on 2026-12-13, before any scanner existed. The first kept scan is from the next phase of work, hours later.

The stronger evidence is that the contract disagreed with the code. Revision 1 asked for the card's padding to be the `space.6` token, 24px. The code used a raw 20px. The first kept scan, `20261214T040009536Z-hosted-b583952`, failed that requirement four times. A contract copied from a scan would have said 20px and passed.

One limit: pull request 1 has no review on it. The signatures check did not exist yet, and the author is the only owner.

### Case 2. A changed spacing value is caught by the rendered check, with its evidence

**Pass.**

The fault is in [`pilot/case-2-fault.diff`](pilot/case-2-fault.diff): a rule in the page's stylesheet overrides the card's padding with 20px. The card's own stylesheet still uses the token.

```
fail  checkout-default    padding-rendered  expected 24px  observed 20px  evidence …/plan-card--padding-rendered--checkout-default.png
pass  checkout-default    padding-binding   expected space.6  observed space.6
blocked: 2 failed, 11 passed, 0 scenarios not checked, 1 excepted, 2 need a person      (exit 1)
```

- Scan: `20261214T171656201Z-local-3d34a38`, kept as [`pilot/scans/case-2-spacing.json`](pilot/scans/case-2-spacing.json).
- Evidence: the screenshot the scan took, [`pilot/screenshots/case-2-padding-20px.png`](pilot/screenshots/case-2-padding-20px.png).

The rendered check failed in both scenarios. The binding check passed, correctly: the component's source still names the token.

### Case 3. A token swapped for an equal literal is caught by the binding check only

**Pass.**

The fault is in [`pilot/case-3-fault.diff`](pilot/case-3-fault.diff): `padding: var(--space-6)` became `padding: 24px`. The page looks identical.

```
fail  checkout-default    padding-binding   expected space.6  observed literal 24px  evidence examples/checkout/src/components/plan-card.css:7
pass  checkout-default    padding-rendered  expected 24px  observed 24px
blocked: 2 failed, 11 passed, 0 scenarios not checked, 1 excepted, 2 need a person      (exit 1)
```

- Scan: `20261214T171658696Z-local-3d34a38`, kept as [`pilot/scans/case-3-literal.json`](pilot/scans/case-3-literal.json).
- Evidence: the file and line the check read.

Cases 2 and 3 together are the clearest result of the pilot. A screenshot comparison would catch case 2 and miss case 3. A lint rule would catch case 3 and miss case 2.

### Case 4. An allowed variant passes and is not reported as drift

**Pass, under this reading.** The plan does not say what "allowed variant" means on this fixture. This report reads it as: a second state of the component that differs from the first in ways the contract permits.

The unchanged build has two such states. The default scenario shows the Pro card. The long-list scenario shows the Team card, which is wider and has a different button name.

```
pass  checkout-default    action-name  expected name matches /^Choose (Starter|Pro|Team)$/  observed "Choose Pro"
pass  checkout-long-list  action-name  expected name matches /^Choose (Starter|Pro|Team)$/  observed "Choose Team"
pass  checkout-default    target-size  expected >= 44x44  observed 286x44
pass  checkout-long-list  target-size  expected >= 44x44  observed 308x44
clear: 0 failed, 13 passed, 0 scenarios not checked, 1 excepted, 2 need a person      (exit 0)
```

- Scan: `20261214T171649238Z-local-3d34a38`, kept as [`pilot/scans/case-4-baseline.json`](pilot/scans/case-4-baseline.json).

The same scan shows a second kind of allowed difference. The long list has seven features where the contract allows six. That fails the check, and a signed exception covers it, so the gate reports it as excepted and does not block.

If "variant" was meant as a named variant in the contract, such as a compact density, v0 has no such thing. The contract lists those under `outOfScope`.

### Case 5. A scenario that cannot run is reported as not checked

**Pass.**

After the build, the long-list scenario's data file was deleted from the served folder, so its card never appeared.

```
build 3d34a38  scenarios checked 1, not checked 1  observations failed 0, passed 7, need a person 1
  not checked  checkout-long-list  locator [data-seam='plan-card'][data-tier='team'] matched nothing within 5s
blocked: 0 failed, 7 passed, 1 scenarios not checked, 0 excepted, 1 need a person      (exit 1)
```

- Scan: `20261214T171701144Z-local-3d34a38`, kept as [`pilot/scans/case-5-not-run.json`](pilot/scans/case-5-not-run.json).

Nothing failed, and the gate still blocked. The scenario's eight checks appear nowhere as passes.

### Case 6. The model drafts one proposal with linked evidence, and declining it works

**Part.** Drafting passes on a real model run. Declining passes only in a test against a stand-in GitHub.

Drafting, in the case 2 copy:

```
npx seam draft run plan-card/padding-rendered/checkout-default/style-equals-token --out draft.json
npx seam draft check plan-card/padding-rendered/checkout-default/style-equals-token draft.json
ok    fix-code, confidence 0.85: The plan card renders with 20px of padding instead of the 24px the contract requires…
```

- The draft: [`pilot/case-6-draft.json`](pilot/case-6-draft.json).
- It cites two observations, both in the case 2 scan, and the check confirmed both exist there.
- The model's process was given seven environment variables, none for GitHub.
- The model said what it could not see: it was given the screenshot's name and no source, so it did not name a cause.

**Why declining is only part.** Three things stand between this and a real decline.

1. The model's answer was "fix the code". That changes no signed file, so there is nothing to put in a pull request and nothing to decline. This is by design (ADR 0023), and it means the most common answer never reaches the decline path.
2. A draft that does change the contract is opened by a bot account, so its author counts for no owner group. The repo has no bot account and no bot token.
3. So the decline path was run in a test: a published draft turns the finding `change-pending`, and closing the pull request turns it `open` again. That test is "a published draft makes the finding change-pending, and declining it leaves the finding open" in `packages/cli/src/draft.test.ts`.

The model's own stability was measured in P18: six eval cases, four runs, 24 of 24 passed, with the same kind of answer every time. Four runs is a small sample.

### Case 7. A fix is approved, merged, deployed and rescanned, and the finding closes only after the rescan

**Pass, from real history.** This happened on 2026-12-14 and was replayed for this report.

| Step | Evidence | Time (UTC) |
| --- | --- | --- |
| Scan of the deployed build fails the padding four times | `20261214T040009536Z-hosted-b583952` | 04:00:09 |
| Fix merged, with all five checks green | [pull request 6](https://github.com/justiny/seam/pull/6) | 04:02:45 |
| Deployed | [deploy run](https://github.com/justiny/seam/actions/runs/49209497107) | 04:02:48 |
| Rescan of the deployed build passes the padding | `20261214T040352032Z-hosted-1c42ab3`, from [this run](https://github.com/justiny/seam/actions/runs/49209545770) | 04:03:52 |

Both scans are on the [`seam-bundles` branch](https://github.com/justiny/seam/tree/seam-bundles/seam-bundles/2026/12/14).

The replay shows when the findings closed. With only the first scan on disk, `npx seam findings --offline` says:

```
5 findings: 4 open, 1 excepted
```

With the second scan added and the index rebuilt:

```
5 findings: 1 excepted, 4 verified
```

Nothing else changed between the two. The merge alone did not close anything, because a merge writes no scan.

Two limits. "Approved" here means the required checks passed and the owner merged their own pull request; no second person reviewed it. And pull request 6 changed the contract and the code together, which the plan allows.

### Case 8. The app is reopened and the decision and its evidence are still there

**Pass.**

This was run on a fresh clone, which starts with no index and no scans.

```
git clone https://github.com/justiny/seam.git
npx seam pull          → pulled 10 new of 10 bundles; rebuilt seam.db: 10 bundles, 160 observations, 5 findings
npx seam serve         → read /api/findings, /api/ledger, /api/contracts, /api/coverage; screenshots taken
(stop the server, delete seam.db)
npx seam index rebuild → rebuilt seam.db: 10 bundles, 160 observations, 5 findings
npx seam serve         → read the same four; screenshots taken
```

The four API answers were byte for byte the same before and after. So were the screenshots.

- [`pilot/screenshots/case-8-drift.png`](pilot/screenshots/case-8-drift.png): the excepted finding, with the reason its owners signed and the scan's own evidence.
- [`pilot/screenshots/case-8-activity.png`](pilot/screenshots/case-8-activity.png): the scan history.

The decision survives because it was never in the app. The exception lives in the signed contract. The evidence lives in the kept scans. The index is a cache.

## False alarms

**None in the hosted scans.** Ten scans of the deployed build are kept, each with 16 observations.

| | Count |
| --- | --- |
| Observations | 160 |
| Failures | 14 |
| Failures that were real disagreements, later fixed | 4, all in the first scan |
| Failures that were the deliberate long-list test data, covered by a signed exception | 10, one per scan |
| Failures with no cause in the product or its data | 0 |
| Scenarios not checked | 0 |

The nine scans after the fix agree with each other exactly: 13 passes, 1 excepted failure, 2 that need a person.

What this does not show:

- The fixture is small, static and built for the purpose. It has no animation, no network data and no fonts that load late. Those are where rendered checks usually go wrong.
- All ten scans ran on the same kind of hosted runner. Nothing compares machines.
- The same "needs a person" line has appeared in every scan since the hand-test requirement was added. Nobody has attested, because the plan says an agent must not. A line that never changes trains people to stop reading it.

## Setup effort

This cannot be stated in hours. An agent built Seam, and the fixture was built alongside it, so there is no outside team whose effort could be timed. What can be counted is what a repo needs before its first useful finding:

- One contract file, written by hand. The fixture's has 8 requirements.
- One scenarios file that says how to reach each state.
- Markers in the component's markup: `data-seam` on the root and `data-seam-part` on each part a requirement names.
- A design tokens file the contract can point at.
- Three workflows for pull requests and one for deployed scans.
- A branch to keep scans on, and branch protection that requires the three Seam checks.

The markers are the real cost. They are a change to product code, made for Seam's benefit, in every component under contract.

## Review friction

**Not measured.** The pilot has one person. They are the author, the only owner of all three groups, and the reviewer. The signing rules exist to stop one side changing the contract alone, and they have never met a second side.

What was observed:

- Every pull request waits on five checks. They finished in a few minutes each time.
- A pull request that touches `.seam/` is signed by its author if the author owns every group. On this repo that is always true, so the signatures check has never asked anyone for anything.
- The deferred live checks are all the same gap. Signing as a second person (P10, P16), publishing as a bot (P17) and declining a model's draft (P18) each need an account the repo does not have.
- One operational snag: a Pages deploy failed once after a merge. Re-running the failed job failed again in a different way. Starting a fresh run worked.

## Found during the run

The card says new features found during the run go here, and are not built.

1. **A draft's evidence links are dead for a local scan.** The pull request text links each cited scan to the `seam-bundles` branch. A scan made locally is never pushed there. Case 6 produced two such links.
2. **The model was not shown the page-level stylesheet.** In case 2 the cause was an override outside the component. The model was given the screenshot's name only, and correctly said it could not name the cause. Rendered checks could record which rule won.
3. **"Fix the code" drafts leave no record.** They go to a job summary and nowhere else. They are also the most common answer.
4. **"Allowed variant" has no definition** in the contract format. Case 4 had to choose a reading.
5. **A scan does not say which pull request it belongs to.** Case 7's table was assembled by matching commits by hand.
6. **The standing "needs a person" line** has no owner and no due date.
7. **Closing a pull request is the only record of a decline.** No reason is kept, and the next draft for the same finding starts from nothing.

## What to change next

In order of how much each would change the answer to the v0 question.

1. **Get a second account and a bot account.** Until then the decide half of the question is untested, and four phases carry deferred live checks. This is setup, not building.
2. **Run the pilot on a component Seam did not grow up with.** The addendum still lists the pilot repo as open. The fixture cannot produce a false alarm it was not designed to produce.
3. **Have a person do the hand test and attest once,** so the "needs a person" line is seen to clear.
4. **Then refine the P20 to P23 cards** with the list above. Items 2 and 3 bear directly on P21, where an agent is asked to fix code.

## How to check this report

- Each scan named above is a file. The hosted ones are on the `seam-bundles` branch. The four local ones are in [`pilot/scans/`](pilot/scans/), reformatted by the repo's formatter and otherwise as written.
- `npx seam pull` then `npx seam findings` reproduces the state in case 8 on any clone.
- The two fault files apply to `main` at `3d34a38` with `git apply`. Building, serving and scanning then reproduces cases 2 and 3.
- Case 6's draft can be checked again only against its scan, so it needs the case 2 steps first.
