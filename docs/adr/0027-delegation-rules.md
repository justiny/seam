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

## Not done in this phase

- **No rule is signed yet.** The repo has no `.seam/rules/` and no `agents` list. Both are signed files, so adding them is Justin's signature, in a pull request of their own after this one merges.
- **No live run.** The four exit checks have not run against GitHub. They need the rule, a planted fault, and Justin's go-ahead for each write.
- **The download of a scan was shown live, read-only.** The merge call was not.

## Limits

- A rule covers one contract. A second contract needs a second rule file.
- The swap check reads lines of text. A stylesheet that splits a value across lines falls outside the rule and goes to a person.
- A workflow started by hand can be started by anyone with push access. The delegate job always checks out the default branch, whichever branch it was started from, but the workflow file itself is read from the branch it is started on. This is the same exposure every bot workflow in the repo has.
- The policy job now downloads an artifact, so it holds `actions: read` as well.
