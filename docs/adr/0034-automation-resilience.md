# 0034 · Pause automation when identity or history is uncertain

## Decision

The loss of visible machine-authored pull requests made a successful GitHub list response ambiguous. The CLI and MCP now share an automation client. Model jobs still receive no GitHub credentials. Human reviews and signing retain their existing policy.

The client accepts only `SEAM_BOT_TOKEN`. GitHub must return a login and a numeric account ID. An operator can also set `SEAM_AUTOMATION_ID` to the expected numeric ID in the local environment or GitHub Actions repository variables. This optional pin protects against a login changing hands. No credential or variable is provisioned by this change.

Publishing checks the authenticated login against the default branch's signed agents list and excludes owners. A GitHub bot flag alone cannot grant access. Delegation still requires the named agent, a current signed rule, matching code and scan evidence, and successful required checks. The authenticated ID must match the pull author's ID when returned by the client. A second live read must show the same open head before merging. GitHub still enforces the head SHA on the merge.

## How history can stop a write

- The writer reads every page of open, merged and closed pulls. Missing fields, duplicate entries, incomplete implementation trailers and unreadable decision records stop automation. Each GitHub record must include its branch name and explicit merge timestamp or null. Only branches beginning with `seam/implement-` contribute implementation attempts. An explicit implementation merge in Git or saved automation evidence can veto a conflicting branch. Quoted attempt examples on ordinary human branches cannot pause unrelated work or consume attempts. Draft deduplication uses the same paginated history.
- A full Git checkout supplies explicit first-parent merge references for Seam draft and implementation branches and delegated merges. The four workflow write jobs fetch full history. A missing or contradictory record pauses publishing and delegation across the repository, even for a different finding. This conservative choice reflects uncertainty about what else is hidden. There is no inference from gaps in issue numbering.
- [Local records](0033-decision-durability.md) can expose a missing pull, a lost merge or changed attempt metadata. They can veto an action. They cannot replace a missing GitHub response or count as a signature.
- Implementation publishing and status require the indexed scans, the observed failure and reconstructible streaks. Attempts for the current streak must start at one and be consecutive. A later passing observation still resets the count on recurrence.
- Each implementation branch name contains a hash of the finding key and streak start plus the attempt number. GitHub's create-ref operation reserves a slot across concurrent runners. A failed publication can leave a reserved branch. Stop and inspect its commits, any existing pull and the workflow log before deciding how to recover.

## Operating while paused

Keep using local checks and human-authored pull requests. Restore a full checkout, retrieve missing scan bundles with `npx seam pull`, and recover damaged local records from a trusted backup. For a GitHub visibility gap, resolve access with GitHub and verify that the referenced pulls are visible to the automation identity. Recheck a finding with `npx seam implement status <finding>` using a reader with equivalent visibility. Status checks make no writes. Do not erase records to clear a pause.

The guard detects contradictions where independent evidence survives. An unseen, unmerged pull can still disappear without leaving a local snapshot or branch. Squash merges and rewritten subjects may omit the recognized Git reference. A fresh runner has no private archive. The Git check covers repository checkouts, while callers supplying only a directory of fixture files have no Git history to compare. This is not proof of a complete external ledger.

## GitHub App assessment

A repository-scoped installation is a good candidate for the next identity provider. Short-lived installation tokens and scoped permissions reduce dependence on a person's sign-in. The current adapter uses the authenticated-user endpoint. An installation token requires a distinct adapter that verifies the installation, repository grant and app bot ID. Simply replacing the token would fail identity verification.

Before enabling an App, test read access to checks, statuses, workflow artifacts, contents and pull requests, then isolate branch and pull creation from delegated merge authority. Verify branch protection and workflow triggering in a test repository. App logins use the `[bot]` suffix, so the current login schemas and signed agent and rule files need a separately reviewed migration. Keep historical identities intact. No App is installed or authorized in this phase.

See GitHub's [installation authentication guide](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation) and [installation token guide](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app).
