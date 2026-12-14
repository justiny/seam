# ADR 0015: The signatures check

Date: 2026-12-13
Status: Accepted, amended the same day (deferring the two-person live checks was Justin's call)
Phase: P10

## Context

P10's card asks for a pure policy function, a workflow that never runs pull request code (INV-9), a `seam/signatures` check on every pull request, and branch protection. It says to verify first which trigger can read reviews and post a check without running pull request code.

## What GitHub's docs say

Read on the day from "Events that trigger workflows" and the REST pages for commit statuses, reviews and branch protection.

- `pull_request_target` "runs in the context of the default branch of the base repository". Its workflow file and its default checkout are the default branch's.
- `pull_request_review` runs with `GITHUB_REF` set to the pull request's merge ref. Its workflow file is therefore the pull request's own.
- `workflow_run` "will only trigger a workflow run if the workflow file exists on the default branch", and it can "access secrets and write tokens, even if the previous workflow was not" able to.
- A commit status is `POST /repos/{owner}/{repo}/statuses/{sha}` with `state` and `context`.
- Reviews are listed "in chronological order", each with `user`, `state` and `commit_id`.

## Decisions

1. **One trigger, from the default branch.** `seam-signatures.yml` runs on `workflow_run` only. It checks out the default branch and nothing else. See the amendment below for why `pull_request_target` is not used.
2. **Pull request and review events are relayed.** `seam-review.yml` runs on `pull_request` and `pull_request_review`, has no permissions and does nothing. Its completion triggers `seam-signatures.yml`. Those events cannot be trusted to run the policy themselves, because their workflow file comes from the pull request.
3. **`seam/signatures` is a commit status** set on the pull request's head commit, not a job name. A `workflow_run` job is attached to the default branch, so its job check would never appear on the pull request.
4. **A relayed event does not say which pull request it was for,** so every open pull request is evaluated again each time.
5. **"Base branch" means the default branch.** Protection is on `main`, and that is where owners are read from. A pull request stacked on another branch is judged by `main`'s owners.
6. **`evaluate` lives in core** with the signature the card gives. `baseContracts` carries each contract's path, so a changed file can be matched to the contract that owns it.
7. **Which owners sign which file (S1, S6).** A contract that exists on the base is signed by its own base owners. An attestation is signed by its contract's owners. Everything else under `.seam/` is signed by `.seam/owners.json` on the base: a new contract, the scenario list, the dismissed list and the owners file itself. With no owners file on the base, such a change cannot be signed.
8. **A pull request that touches several of those needs every set of owners.**
9. **A person's latest review that takes a position stands (S2, S3).** A later comment does not withdraw an approval. A later request for changes or a dismissal does. An approval counts only when its commit is the current head.
10. **`allowOverlap` lives in `.seam/owners.json` (S7)** and is false when the file is absent. With it false, people are assigned to groups so that as many groups as possible are covered, and one person covers one group.
11. **The pilot's owners file** names `justiny` in every group with `allowOverlap` true (ADR 0005).
12. **Bots (S5)** are accounts whose GitHub type is not `User`. A deleted account counts as one.
13. **Logins are compared without regard to case.**
14. **The token is the workflow's own,** with `contents: read`, `pull-requests: read` and `statuses: write`. No secret is added.

## Known limits

- **Anyone with push access to the repository can forge the status.** A workflow on a branch of this repository may give itself `statuses: write` and set `seam/signatures` green. Pull requests from forks cannot: their token is read-only. Closing this needs a GitHub App whose identity branch protection can require. The pilot has one person with push access, so this is recorded and left.
- **With `allowOverlap` true and one owner, every pull request Justin opens is signed at once.** The check proves the machinery, not the teamwork.
- **The live exit checks that need a second person and a bot account are deferred.** They are covered by the unit table until a second account exists.
- **Branch protection is applied after this pull request merges,** because the workflow must be on `main` before its status can be required.

## Amendment: `pull_request_target` is blocked

The first version also ran on `pull_request_target`. Its first real run ended as a startup failure with no jobs. GitHub's changelog of 2 November 2026, "pull_request_target blocked by default December 2", says the event is blocked by default in public repositories unless an Actions event policy allows it, and that a blocked attempt is a failed run with an error annotation.

Seam does not ask for that policy. The relay already carried review events, so it now carries pull request events as well, and `seam-signatures.yml` has one trigger.

- A pull request that deletes or breaks the relay gets no status. A required status that is missing blocks the merge, so this fails closed.
- A push to a pull request leaves its new head with no status until the relay and the evaluation finish, about a minute.

## Amendment 2026-12-14: live checks with a machine account

A machine account, `seam-bot`, was added as a collaborator. Pull request 29, opened by it, gave the check its first author who is not an owner.

| Live exit check | Result |
| --- | --- |
| Approvals from all groups turn it green | Passed. One approval from justiny covered all three groups, 32 seconds after it was given |
| Approvals from one group leave it red | Not shown. It needs a second owner, since overlap is allowed and one person owns every group |
| A push after approval turns it red again | Passed for a push that changed the signed file. An empty commit left it green, because GitHub reported the approval on the new commit |
| An approval from a bot account changes nothing | Not shown. It needs a third author |

A second proposal, pull request 31, tested which pushes make an approval stale. A commit that changed only another file did, and so did a merge commit that brought one in. An empty commit did not, twice. A merge of `main` itself was not tested. Decision 9 therefore holds as written: an approval covers the commit it was given on, and GitHub moves it forward only across a push that changes nothing.

Decision 12 stands, and has a consequence worth stating. A machine account is a `User` to GitHub, so rule S5 does not apply to it. It counts for no group only because it owns none.
