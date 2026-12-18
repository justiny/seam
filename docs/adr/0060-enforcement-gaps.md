# 0060 · Close five gaps between the invariants and what enforces them

Date: 2026-12-17
Status: Proposed (Justin asked for the gaps a review of the repo found to be repaired; he has not read this record)

A review of the repo on 2026-12-17 compared the invariants with the workflows and the code that enforce them. The policy functions held. Several gaps were at the edges: when a decision is made again, what a reader does when a file will not load, and which commit a workflow trusts. This closes five of them. It changes no signed file, no schema and no rule about who must sign.

## Whose decision does it help?

An owner who reads a green `seam/signatures` status, or an empty Findings screen, and acts on it. Each change below removes a case where that reading could be wrong without anyone having done anything wrong.

## Decision

1. **Signatures are decided again when the default branch moves.** `seam-signatures` now also runs on a push to `main`. Before, it ran only after a pull request event. A merge that changed the owners, a contract or a rule left every other open pull request with the status it had under the old base.
2. **One pull request that fails does not leave the others undecided.** `seam signatures` decides each pull request on its own. When GitHub fails on one, the rest still get their status, the command names the one that failed and exits 1.
3. **A base file that is not valid stops a review.** The Reviews screen and the MCP server read the base branch's contracts, owners and rules through `review.ts`. That reader left out a file that did not validate, so its paths fell to the owners in `.seam/owners.json` and could read as signed. `seam signatures` already refused. Both now refuse, and the message names the file (INV-8).
4. **A contract that does not load is an error, not an empty list.** `/api/findings` returned no findings for any failure to read them. Only a missing index is an honest empty list. Any other failure now answers 500 with the reason.
5. **The model workflows run the default branch.** `seam-draft`, `seam-intent` and `seam-implement` checked out whichever ref a person started them from. A run started from a branch used that branch's prompt, tool list and publishing code, none of them signed, in a job that holds the bot's token. They now check out the default branch, as `seam-delegate` already did.

Two smaller checks came with these.

- **A pull request with 3,000 files or more is refused.** GitHub lists no more than that. A change under `.seam/` past the limit would not have been seen.
- **An observation names a contract its bundle recorded.** A bundle is not valid when an observation's contract is missing from `inputs.contracts`. Readers fell back to revision 0 for it (INV-5). All 118 bundles in the local copy of `seam-bundles` pass the new check.

## Left for a decision

These came out of the same review. Each changes policy, stored data or a GitHub setting, so none is built here.

- **A pull request can change the code that checks it.** `seam/contract` and `seam/scan` run the pull request's own code, and only paths under `.seam/` need a signature. Today only an owner can merge, so the merge is the check. One option: a code change by anyone who is not an owner needs one owner's approval on the head commit, as a machine account's already does.
- **An author who is an owner counts as signed, whatever commits follow.** GitHub does not let an author approve. With one owner in every group, each `.seam/` change is signed when it is opened, including commits another account pushes to the branch later. A second owner is the real fix (ADR 0005).
- **Any passing bundle verifies a finding.** A scan made on a laptop of code that is not merged closes it, and the `seam-bundles` branch is not protected. The runner name is whatever the command was given, so filtering on it would not be a control. Protecting the branch is a GitHub setting.
- **Branch protection.** `main` does not require branches to be up to date, lets an admin bypass, and requires no review.
- **A dismissal has no scope.** It matches a finding's key alone, with no revision, observed value or end date. The gate ignores it, so it hides a finding on the screens and does not unblock anything.
- **Hand tests are not in `seam findings` or `list_drift`.** Only Overview shows one that is due.
- **Signed state is read from the working tree.** On a branch, an exception that is not merged reads as signed in the local screens and the MCP server.

## Consequences

- Every merge to `main` starts one more `seam-signatures` run.
- Starting a model workflow from a branch no longer tests that branch's prompt. Test a prompt change with `npx seam draft run` on this machine.
- The Findings screen shows the server's error when a contract is broken. It showed a clean list before.
- How to test it: five unit tests, one per decision or check that code carries. The two workflow changes have no test and were read, not run.
