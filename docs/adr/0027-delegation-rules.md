# ADR 0027: Delegation rules

Date: 2026-12-14
Status: Accepted
Phase: P22

## Context

P22's card lets people sign a rule once, so an agent acts under it without a signature each time. ADR 0024 refined the card. Reading it against the code showed a gap: a rule would grant a permission nothing withheld. `seam/signatures` only guarded files under `.seam/`, so the agent's fix in pull request 41 passed it with nobody signing. Justin decided four things before the build. The rest are choices the card left open.

## Justin's decisions

1. **Gate first, then waive.** A machine account's code change needs a person's approval. A signed rule waives it for changes that match. The alternative, a rule that only records, gave the rule nothing to do.
2. **A machine account is one the base branch lists.** `.seam/owners.json` gains an optional `agents` list. The bot test until now was GitHub's account type, and `seam-bot` is an ordinary user account, so the gate would never have applied to it.
3. **Any one owner approves.** A machine's code change that no rule covers waits for one current approval from any person `.seam/owners.json` names.
4. **The bot merges, from a workflow a person starts.** Nothing merges on its own. The plan keeps automatic triggers out of scope.

## Decisions

1. **A listed account is a bot everywhere.** It signs for no group, its approvals are ignored, and its code changes are gated. This closes the split the pilot found, where "bot" meant GitHub's type in one place and the machine account in another. GitHub's type still counts, so an app's account is gated without being listed.
2. **The gate lives in the one signatures policy** (INV-8). `evaluate` already decided `.seam/` changes. It now also decides a machine's change that touches nothing under `.seam/`. Its result says which of the two it looked at, who may approve, and the rule it was satisfied under.
3. **A rule is the first exception to S5.** Under S5 a bot counts for nothing. Under a rule, a bot's pull request is satisfied with no person signing it. The exception is narrow: it never applies when the pull request changes any file under `.seam/`.
4. **A rule is one signed file**, `.seam/rules/<name>.json`, with `name`, `agent`, `action`, `conditions` and `signedBy`. Its schema takes one action, `merge`, and one set of conditions. A field the schema does not know is refused, so a rule cannot be widened by adding one. A new kind of rule is a code change.
5. **`signedBy` has to be true.** A pull request that adds or changes a rule is satisfied only when everyone the file names has signed that pull request and is an owner. Otherwise the file would record a signature nobody gave.
6. **`seam validate` checks a rule against the rest.** It must name a contract in the repo, an account listed under `agents`, and owners as signers.
7. **The first rule's conditions are all script checks** (INV-4):
   - The pull request targets the default branch and changes only the contract's code file and stylesheets, the same paths the coding agent may edit. The tokens file is outside them.
   - Every changed line replaces one literal with `var(--…)` for a token that one of the contract's `token-binding` requirements names. No line is added or removed. A fallback beside the token, a different token, or a second kind of edit puts the change outside the rule.
   - The rendered result is unchanged. Every `style-equals-token` observation for the contract passes in both scans with equal observed values. Both scans checked the base branch's contract revision with the same tokens. The pull request's scan is of its current head.
8. **"The base scan" is the newest deployed scan**, the newest bundle a hosted runner pushed to `seam-bundles`. A scan made on a laptop is never compared with.
9. **The file comparison is base branch tip against pull request head.** If the base moved since the branch was cut, the comparison shows extra lines and the rule does not cover it. That errs toward asking a person.
10. **The pull request's scan is read as data.** The policy job downloads the bundle that `seam/scan` uploaded for the head commit, from the `seam-pr` workflow's run and no other, unpacks it with a small reader that checks every size, and validates it with the one bundle validator. Nothing from the pull request is checked out or run in that job (INV-9).
11. **The policy job also runs when a scan finishes.** A rule needs the scan, and the scan ends after the pull request opens.
12. **`seam delegate --pr <n>` merges, and decides for itself.** It reads rules, owners and contracts from its checkout of the default branch, builds the same input and calls the same `evaluate`. It never reads the posted `seam/signatures` status. It merges only when a rule covers the pull request, the token belongs to the rule's agent, and `seam/contract` and `seam/scan` passed. It merges at the commit it evaluated. GitHub refuses if the head moved.
13. **The merge names the rule** in two lines of its message, `Seam-Rule` and `Seam-Rule-Signed-By`.
14. **The ledger does not trust those lines for the signer.** It finds merges by the `Seam-Rule` line, then reads who signed from the rule file the branch held just before the merge. A merge that names a rule the branch did not hold is shown as exactly that.
15. **Revoking is deleting the file**, by a pull request the owners sign. The next evaluation finds no rule.
16. **The review screen shows a machine's code change** with the reasons and a Sign button for an owner. A person can approve it without leaving Seam.

## Forged statuses

ADR 0024 asked this phase to address them. Anyone with push access can post a green `seam/signatures` on any commit.

- **The bot's merge is not moved by a forged status.** `seam delegate` computes the answer again from the default branch. A test posts a forged green status on a change no rule covers and shows no merge.
- **A person's merge still is.** Someone with push access can forge the status and press merge on GitHub. That was true before this phase and stays true. A rule does not widen it: the bot acts only on its own computation.
- **Closing it needs GitHub's settings, not Seam's code.** Options for later: a branch rule that requires the status from one named app, or required reviews. Both are Justin's to choose.

## What was tried

- **The four exit checks pass against a fake GitHub**, in `packages/core/src/rules.test.ts` and `packages/cli/src/delegate.test.ts`. The fault is acceptance case 3's, as ADR 0024 asked: the token swapped for its literal.
  - A matching bot pull request is satisfied, and the status reads "Satisfied under rule token-swap, signed by justiny."
  - A bot pull request that changes the literal to another literal waits for justiny, and passes once justiny approves, with no rule cited.
  - With the rule file gone, the same matching pull request is blocked.
  - A merge under the rule appears in the ledger with the rule and its signer. One test reads them from a real git history.
- **The rule is read from the base branch even when the pull request edits it.** A bot pull request that rewrites the rule and changes code is not covered, and needs every group.
- **Pull request 41, the agent's real fix, was replayed.** Its real scan was downloaded through the new path, and the deployed scan of the faulty commit was the base. The rule covers it. The same file with the fallback the agent once wrote, `var(--space-6, 24px)`, is not covered.
- **Twenty-one ways to fall outside the rule** are one table of cases, each with its reason.

## Live run, 2026-12-15

Justin signed the rule by approving the merge of pull request 46, which added `.seam/rules/token-swap.json` and listed `seam-bot` under `agents`. He then approved a live run of three steps, with the admin override for the planted fault.

1. **The fault was planted.** Pull request 47 swapped the padding token for `24px`, acceptance case 3's fault. Its `check` and `seam/scan` failed as intended. It was merged with the admin override. The deployed scan opened two `padding-binding` findings.
2. **The agent fixed it.** The `seam-implement` workflow ran, and `seam-bot` opened pull request 48, one line back to `var(--space-6)`.
3. **The rule covered it.** `seam/signatures` on pull request 48 first read "Waiting for an approval from justiny." Twenty seconds later, when the scan had finished, it read "Satisfied under rule token-swap, signed by justiny." The pull request has no reviews.
4. **The bot merged.** The `seam-delegate` workflow, started by hand with the number 48, printed "merged #48 as b1a30be under rule token-swap, signed by justiny". GitHub records `seam-bot` as the merger. The merge commit carries the `Seam-Rule` lines.
5. **The fix is verified.** After the deploy, both findings read `verified`, and `main` is green.

About nine minutes passed from the fault's merge to the bot's merge.

| Exit check | Result |
| --- | --- |
| A matching bot pull request passes `seam/signatures` and cites the rule | Passed live, pull request 48 |
| The ledger entry names the rule and the person who signed it | Passed live. The Activity screen's data lists the merge by `seam-bot` under `token-swap`, signed by justiny, read from the rule file on the branch |
| A bot pull request outside the rule still needs people | Tests only. The first red status on pull request 48 is partial evidence: before its scan existed the rule did not cover it, and it waited for justiny |
| After the rule is revoked, the same kind of pull request is blocked | Tests only. Justin chose to stop before revoking |

Three things the run showed:

- The policy's first answer on a bot pull request is always red, because the scan is not there yet. It turns green without anyone acting.
- A local Seam app started before this phase showed no ledger entry until it was restarted. It runs the code it was started with.
- Three tests pinned the exact contents of the signed files and broke when the rule was added. Pull request 46 unpinned them. The suite passes with the rule and without it.

## Not done in this phase

- **Revocation has not run live.** Neither has a bot pull request that stays outside the rule once its scan exists. Both pass in tests.
- **One live run.** Nothing here measures how often the agent's fix matches the rule.
- **The rule is still in force.** Anyone who can start the `seam-delegate` workflow can have a matching `seam-bot` fix merged.

## Limits

- A rule covers one contract. A second contract needs a second rule file.
- The swap check reads lines of text. A stylesheet that splits a value across lines falls outside the rule and goes to a person.
- A workflow started by hand can be started by anyone with push access. The delegate job always checks out the default branch, whichever branch it was started from, but the workflow file itself is read from the branch it is started on. This is the same exposure every bot workflow in the repo has.
- The policy job now downloads an artifact, so it holds `actions: read` as well.

## Follow-up review of the first live merge

The original line comparison could use a passing padding measurement to support a
change to a different property. To establish that the rendered check measures the
actual change, the evaluator now matches the declaration to a binding and a rendered
requirement with the same part, property and token.

- PostCSS reads the base stylesheet. The evaluator reconstructs each allowed line by
  replacing the complete literal value alone. It accepts a direct declaration under
  the part's selector in a top-level rule. Code strings, comments, partial values,
  conditional rules and other unmeasured changes go to an owner for review.
- Each scenario needs exactly one observation for each rendered requirement in
  each scan, with the expected check kind. A missing target branch also requires
  human review. Conflicting results for a required check prevent a delegated merge.
- Replaying pull request 48 with the deployed scan of `baf244a` and the original
  scan artifact for `9fe5f5a` still satisfied the rule. This was a read-only replay.

These checks narrow when the script can establish unchanged rendering. The signed
rule and the files the implementation agent can propose changes to are unchanged.
