# Seam v0 pilot report

Date: 2026-12-14
Phase: P19, the acceptance run
Status: written by Claude from the run below. **Justin has not reviewed it yet.** Updated later the same day with two live runs of the model step; see "Live runs after the report".

## The question

v0 set out to test one thing: whether an approved contract makes a disagreement between design and code easier to understand, decide and verify.

## The short answer

On the fixture, yes for *understand* and *verify*, and only partly for *decide*.

- **Understand.** Every disagreement arrived as one line: the requirement, the scenario, what the contract expects, what a script observed, and a pointer to the evidence. Two different checks told two different stories about the same padding, and that difference was the useful part.
- **Verify.** A finding closed only when a later scan of the deployed build passed. Merging the fix did not close it. The history rebuilt itself from files on a fresh clone.
- **Decide.** At the time of the acceptance run, the deciding steps worked only against a stand-in GitHub. A bot account was added afterwards, and a model's draft was then published and declined on the real repo. Approving through Seam and merging after a signature are still not exercised. The pilot has one person, so it still says little about review friction between people.

Seven of the eight cases passed in the acceptance run and one passed in part. The live runs afterwards turned that one into a pass.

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
| 6 | The model drafts one proposal with linked evidence, and declining it works | Part in the acceptance run. Pass in the live run afterwards |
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

**Part in the acceptance run, pass afterwards.** In the acceptance run, drafting passed on a real model run and declining passed only in a test against a stand-in GitHub. The second live run, described under "Live runs after the report", then did both on the real repo. What follows is the acceptance run as it happened.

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

## Live runs after the report

After this report was first written, Justin created a bot account, `seam-bot`, and two repository secrets. The `seam-draft` workflow then ran twice on the real repo. Each run planted the page-level padding fault on `main` with an approved override of the failing checks, and reverted it afterwards.

### First run: the model said "fix the code"

| Step | Evidence |
| --- | --- |
| Fault merged over failing `seam/scan` and `check` | [pull request 22](https://github.com/justiny/seam/pull/22) |
| Deployed scan reopens two verified findings | `20261214T190130737Z-hosted-9cdffcd` |
| Model job prints its environment: the Claude token, `HOME`, `LANG`, `LOGNAME`, `PATH`, `USER` | [workflow run](https://github.com/justiny/seam/actions/runs/49367457173) |
| Model answers `fix-code`, so no pull request opens | same run |
| Fault reverted, findings verified again | [pull request 23](https://github.com/justiny/seam/pull/23), `20261214T190747120Z-hosted-b3f9c13` |

The model's reasoning was sound and showed three things about its input.

- It never saw the reason for the change. The deployed build is a merge commit, and its message is only the pull request's title.
- The title said "Live check" and the branch was named for one. The model read those and concluded this was a test.
- It was given no token values, so it could not name a token equal to 20px.

The first and third were defects. [Pull request 24](https://github.com/justiny/seam/pull/24) fixed them.

### Second run: drafted, published, declined

The fault's commit and title were worded as a real design change this time. No design review took place, and the pull request's description and the revert both say so.

| Step | Evidence |
| --- | --- |
| Fault merged | [pull request 25](https://github.com/justiny/seam/pull/25) |
| Deployed scan opens two findings | `20261214T192148522Z-hosted-272026a` |
| Model answers `change-contract`: the requirement's token from `space.6` to `space.5` | [workflow run](https://github.com/justiny/seam/actions/runs/49371872779) |
| Publishing refused: the bot's fine-grained token cannot write to a repo owned by another personal account | same run, first attempt |
| With a classic token, the bot opens a pull request labelled `seam-proposal` | [pull request 26](https://github.com/justiny/seam/pull/26) |
| `seam/signatures` fails, asking for justiny in all three groups | pull request 26's checks |
| The finding reads `change-pending`, linked to pull request 26 | `npx seam findings` |
| Declined: closed without merging | pull request 26 |
| The finding reads `open`; the contract is still revision 4 | `npx seam findings` |
| Fault reverted, findings verified after the rescan | [pull request 27](https://github.com/justiny/seam/pull/27), `20261214T193650105Z-hosted-3f4b5cb` |

Two notes on that table. The decline was carried out by Claude through Justin's GitHub sign-in, on Justin's instruction. And it was a plain close, not Seam's own Decline button.

This was the first time `seam/signatures` blocked anything. Until then the author had always been the owner.

### Third run: published through the MCP server, signed in Seam

A test proposal, adding "print layout" to the contract's out-of-scope list, was published through the MCP server with the bot's token. Its description said it was a test and would not merge. Justin ran the publish and did the signing. It was closed without merging.

| Step | Evidence |
| --- | --- |
| The MCP server's `draft_proposal` publishes as the bot | [pull request 29](https://github.com/justiny/seam/pull/29), by `seam-bot` |
| A second publish for the same finding returns the same pull request | both calls answered number 29 |
| `seam/signatures` fails, asking for justiny in all three groups | pull request 29's statuses |
| Seam's Contract screen lists it, with three groups unsigned | `/api/pulls/29` |
| Justin presses Sign in Seam; GitHub records an approval | review by `justiny`, 20:12:09 UTC |
| `seam/signatures` turns green 32 seconds later | "Every group is signed for contract plan-card." |
| An empty commit is pushed: the check stays green | see below |
| A commit that changes the proposal is pushed: the check turns red | "The approval from justiny is stale" |
| Closed without merging; the contract is still revision 4 | pull request 29 |

**The empty commit is the surprise.** Seam counts an approval only for the commit it was given on, and it reads that commit from GitHub. After an empty commit was pushed, GitHub reported the approval as being on the new commit. After a commit that changed the file, GitHub left the approval on the old one. So the rule held for a push that changed what was signed, and GitHub itself carried the approval across a push that changed nothing. This is one observation, not a documented GitHub rule.

### Fourth run: which pushes make an approval stale

The empty-commit surprise raised a question that matters for P22: can an approved proposal gain changes and still read as signed? A second test proposal, [pull request 31](https://github.com/justiny/seam/pull/31), was published by the bot and signed twice by Justin in Seam's screen. It was closed without merging.

| Push after approval | Where GitHub put the approval | `seam/signatures` |
| --- | --- | --- |
| A commit that changes the signed contract (third run) | Left on the old commit | Red: stale |
| A commit that changes only another file | Left on the old commit | Red: stale |
| A merge commit that brings in another file | Left on the old commit | Red: stale |
| An empty commit (third run) | Moved to the new commit | Green |
| An empty commit (this run) | Moved to the new commit | Green |

So an approval follows a push only when that push changes nothing. Any change to any file, signed or not, needs a fresh signature. Seam's rule, an approval counts only for the current head, held in every case that matters.

Two limits. The merge was from a side branch, not from `main`, because `main` had not moved; GitHub may treat a merge of the base branch differently. And each row is one observation, two for the empty commit.

### What the live runs still did not cover

Each of these needs an account the repo does not have.

- **"Approvals from one group leave the check red."** Justin owns all three groups and overlap is allowed, so one approval covers all three. It needs a second owner.
- **"An approval from a bot account changes nothing."** The bot cannot approve its own pull request, and a pull request Justin opens is signed already. It needs a third author.
- **Seam's bot rule itself.** Seam treats an account as a bot when GitHub's type is not `User`. `seam-bot` is a machine account, and GitHub's type for it is `User`. It counts for no group because it owns none, which is a different rule. The bot rule has only been tested against a stand-in.
- **"A login outside the owners is refused in the UI."** That needs the app run with a non-owner's sign-in.
- ~~A bot pull request merged after a signature.~~ Shown later the same day in P20's live run: pull request 35 was signed and merged, and the contract moved to revision 5. See ADR 0025.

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
- At the time of the acceptance run, the deferred live checks were all the same gap: an account the repo did not have. The bot account has since closed that gap for P18. Signing through Seam (P16) and the MCP server's publish (P17) are still to run.
- A bot-authored pull request is the first thing the signatures check has blocked. It asked for the owner in all three groups.
- The bot's first token was refused. A fine-grained token cannot write to a repo owned by another personal account. A classic token with one scope worked.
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

Found in the live runs:

8. **One finding, one requirement can leave the contract inconsistent.** The right change in the second run touched two requirements: the rendered padding and its binding. The draft could change only one, and the model said so. Merging it would have left the binding at `space.6`.
9. **A draft names one finding.** The same requirement failed in two scenarios. One finding became `change-pending` and the other stayed `open`, though one merge would settle both.
10. **A planted fault cannot merge without an override.** The checks block it, as they should. A demo that needs a fault on the live site needs another way to get one there.
11. **The Pages deploy failed after three of the day's merges** with the same missing-artifact error. A fresh run fixed it each time. A failed deploy silently skips the deployed scan.
12. **A model reads its surroundings.** Wording such as "live check" in a title changed its answer. A commit message is evidence the model weighs, and anyone who can write one can lean on the draft.
13. **A contract change could never pass the general `check`.** Fixed the same day in two steps. Eighteen tests in five files assumed revision 4, not two as first written here; pull request 33 made them read the revision. Eight more assumed the feature limit of six, found only when a real proposal changed it; pull request 36 made them read the limit. Other contract values may still be assumed by tests.
14. **An approval can follow a push that changes nothing.** See the third and fourth live runs. It did not follow a push that changed another file, or a merge commit that brought one in. A merge of `main` itself was not tested.
15. **"Bot" means two things.** The machine account is a `User` to GitHub, so Seam's bot rule (S5) never fires for it. P22 lets "the bot" merge under a rule and needs to say which meaning it uses.

## What to change next

In order of how much each would change the answer to the v0 question.

1. **Decide what the remaining live checks are worth.** The bot account made publishing, signing in Seam, declining and the stale-approval rule provable, and all four passed. What is left needs a second owner or a third author.
2. **Run the pilot on a component Seam did not grow up with.** The addendum still lists the pilot repo as open. The fixture cannot produce a false alarm it was not designed to produce.
3. **Have a person do the hand test and attest once,** so the "needs a person" line is seen to clear.
4. **Then refine the P20 to P23 cards** with the list above. Items 2 and 3 bear directly on P21, where an agent is asked to fix code.

## How to check this report

- Each scan named above is a file. The hosted ones are on the `seam-bundles` branch. The four local ones are in [`pilot/scans/`](pilot/scans/), reformatted by the repo's formatter and otherwise as written.
- `npx seam pull` then `npx seam findings` reproduces the state in case 8 on any clone.
- The two fault files apply to `main` at `3d34a38` with `git apply`. Building, serving and scanning then reproduces cases 2 and 3.
- Case 6's draft can be checked again only against its scan, so it needs the case 2 steps first.
