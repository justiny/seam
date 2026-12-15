# 0033 · Preserve decision evidence in the checkout

## Why

A pull request can disappear from GitHub while its merge survives in Git. The merge alone cannot tell a teammate who objected, what they asked for, or which version they approved. A missing review and a successful read that returned zero reviews have different meanings.

## Decision

Keep versioned, append-only snapshots under `seam-decisions/` in the project root. Open **History → Saved records** to read them. The view works after restarting the server without a GitHub connection. Decisions and All activity continue to use current GitHub responses, local Git history and the scan index. No signing, merge, attempt limit or finding check reads the archive.

| When Seam sees evidence | What survives |
| --- | --- |
| Seam publishes a proposal or implementation | The creation receipt identifies the pull, author and head. A contract proposal includes the original reason, base revision and JSON Patch. If the response lacks a head, Seam tries a separate read. |
| Reviews reads a signed change or an explicitly linked finding, including the refresh after a review | The author, head, changed paths, description, and returned reviews with their original text, state, reviewer, time and reviewed commit where available. |
| History refreshes | Snapshots of linked changes, signed proposals including closed attempts, and pulls naming findings. A unique GitHub commit association is stored separately with the full SHA, pull number and URL. |
| History reads a delegated merge | Git author, commit, time, named rule and signers from the parent revision. A missing rule leaves signers unknown. Signing a rule does not imply personal review of the merge. |

Account records retain the login and GitHub ID when supplied. Automation includes GitHub bots and accounts listed as agents in the checkout at capture. A deleted account reported as ghost has unknown identity. Classification describes the observation and cannot prove historical eligibility. The Git author is a separate attribution.

## Storage and recovery

Each file contains one observation and a capture time. A SHA-256 filename identifies the evidence. Repeat reads keep the first copy. Changed evidence gets a new file, so several snapshots may include the same review. A flushed temporary file becomes visible through an exclusive hard link. The reader checks the schema and evidence digest and reports unreadable records. This detects accidental evidence changes. Anyone with filesystem access can delete or replace files, and the capture time is outside the digest.

The directory is private by default and ignored by Git. It contains original participant text that may later be edited or removed upstream. Protect it like the repository, apply the team's retention policy, and avoid publishing it. For recovery, back up the entire directory including its hidden ignore file to restricted storage. Restore it under the same project root and reopen History. Keep backups separate for each repository. A fresh clone alone has no saved records.

## Limits

Capture is opportunistic. A checkout can preserve only what it observed. An unavailable service, a lost post-review refresh or an unwritable directory can leave gaps. Check History for capture warnings and publication logs for receipt failures. A failed archive write never triggers another GitHub write. No historical approvals are inferred from Git messages, imported email or adjacent dates. The archive does not collect private research answers, fetch issue discussions or synchronize between machines.

## Review the behavior

[Desktop](0033/saved.png) · [Phone](0033/phone.png)

Both screenshots use synthetic records. The browser regression starts a second server over the same directory without GitHub and follows a commit to the saved review. Server tests also cover a successful GitHub response that omits an earlier link, a failed archive write and a saved approval that cannot satisfy a fresh policy check.
