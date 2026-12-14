# ADR 0024: Refinements to the stage 7 cards

Date: 2026-12-14
Status: Accepted
Phase: after P19

## Context

The build plan says the P20 to P23 cards are drafts, to be refined after P19 using the pilot report. Claude proposed refinements on 2026-12-14 and Justin chose to record them as an ADR. No item was struck. The four questions Claude declined to decide stay open and are listed at the end.

The plan files are not edited by agents. Until Justin updates `docs/plan/build-plan.md`, a phase in stage 7 reads its card together with this ADR. Where they differ on a point below, this ADR is the later decision.

Three draft exit checks cannot run as written. They are marked.

## A prerequisite for the whole stage

**A bot account with a token comes before P20.** Every card opens pull requests the way P18's second job does, and that needs a bot. The pilot report found this one gap behind every deferred live check.

- A second person is not needed. A bot-authored pull request counts for no owner group, so the owner signs it by reviewing it. That exercises the real signing path with one human.
- The setup is its own short phase. Its exit check: the deferred live checks from P10, P16, P17 and P18 pass.
- Creating the account, the token and the repository secrets is Justin's to do.
- Status on 2026-12-14: the account `seam-bot` and both secrets exist, and P18's live checks pass (ADR 0023, second amendment). The live checks for P16 and P17 then passed, and two of P10's three (ADRs 0015, 0021, 0022). What remains needs a second owner or a third author.

## P20 · Intent to contract

1. **The first exit check cannot run as written.** It turns "the price is the largest text on the card" into a `largest-text` requirement. The contract already holds that requirement, as `price-largest`. The exit check uses an intent the contract does not hold yet. Which sentence is open.
2. An intent that duplicates an existing requirement produces no patch and names the requirement that already covers it. This is an exit check.
3. The patch follows the rules P18 built: one requirement touched, revision raised by one, written against the current revision.
4. One eval case hides an instruction inside the intent sentence. Here the untrusted text is the main input.
5. The card says what the plain restatement is checked against. Nothing verifies a model's prose today.

## P21 · Contract to code

1. **The first exit check has no fault to fix.** The planted padding fault was fixed in pull request 6. The card says how a fault is planted. The two fault files in `docs/pilot/` serve, each on its own branch.
2. **The path rule would reject the right fix for one of them.** The card rejects any change outside the contract's `source` paths. In acceptance case 2 the fault was a page-level stylesheet, outside `source`. Whether the agent gets a named wider area, or that case is declared out of reach, is open.
3. The agent is given what the model lacked in acceptance case 6: the rule that won, or the files that style the part.
4. Failed attempts are recorded somewhere that lasts. The limit of two attempts per finding counts from that record.
5. The card names the credential the writable job holds. P18's isolation, a model with no tools, does not carry over to a coding agent unchanged.
6. The exit check "reaches `verified` after the deploy" says that a person merges in the middle.

## P22 · Delegation rules

1. The first rule is tested with acceptance case 3's fault file: a literal swapped for the token the contract names.
2. "The rendered result is unchanged" is a check a script makes. Every `style-equals-token` observation for that requirement passes in both the base scan and the pull request's scan, with equal observed values.
3. The card names the rule as the first exception to S5, under which a bot counts for no group and its reviews are ignored.
4. An exit check shows the rule is read from the base branch even when the pull request edits the rule (INV-9).
5. The phase's ADR addresses forged statuses. Anyone with push access can set `seam/signatures`, and a rule that merges without a person raises the cost of that.

## P23 · Demo and article

1. The card says whether the demo runs against the live repo or a local stand-in. From a clean clone to a verified finding includes a merge, a deploy and a hosted scan. Which it is, is open.
2. The card names the fault and the intent the demo uses, so P20 and P21 build toward one story.
3. The article's account of what did not work is taken from the pilot report: review friction was never measured, false alarms were tested only on a fixture built for the purpose, and markers in product code are the real setup cost.
4. The article says whether a pilot ran on a component Seam did not grow up with. Whether one runs first is open.

## Open decisions

These are Justin's, and no phase assumes an answer.

| Question | Blocks |
| --- | --- |
| Which intent sentence does P20's first exit check use? | P20 |
| May P21's agent change files outside the contract's `source`? | P21 |
| Does the demo run live or against a local stand-in? | P23 |
| Does a pilot on an outside component happen before the article? | P23 |

## Limits

- This ADR does not change the plan files. The cards and this ADR must be read together until the plan is updated.
- One candidate for P20's sentence was mentioned, "no card lists more than five features on the default page". Only the existence of the `max-count` kind was checked, not whether that sentence fits it.
