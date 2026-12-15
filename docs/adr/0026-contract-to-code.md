# ADR 0026: Contract to code

Date: 2026-12-14
Status: Accepted
Phase: P21

## Context

P21's card asks for the third bounded use of a model: a coding agent fixes an open finding, and the checks decide whether it worked. ADR 0024 refined the card and left one decision to Justin. This ADR records his answer and the choices the card left open.

## Justin's decision

**The agent may not change files outside the contract's source.** A fault whose cause lies elsewhere is reported as out of reach, with the file named. A wider area, if ever wanted, is a signed contract change.

## Decisions

1. **The agent is three signed files** in `.seam/agents/implement/`: a prompt, an output schema and a tool allowlist. The allowlist is `Read`, `Edit`, `Glob` and `Grep`. It cannot run a command, reach the network or create a file.
2. **The agent works in a copy of one commit**, extracted with `git archive`. The copy has no `.git`, no installed packages, no scan data and no uncommitted work. The real checkout is never edited.
3. **The agent cannot read or write outside its copy.** The run sets Claude Code's `blockReadsOutsideWorkingDirectories` and `blockWritesOutsideWorkingDirectories`, with edits accepted inside the copy. This is the answer to ADR 0024's point that P18's isolation does not carry over. See "What was tried" for the test of it.
4. **The credential in the agent's job is the Claude sign-in and nothing else.** No GitHub token, as INV-1 says. The checkout step does not persist one.
5. **The editable files are the contract's code file and its stylesheets.** The tokens file is left out, though `source` names it. A token's value is shared by every contract, and changing it would make a failing check pass by moving the target. This narrows the card, which says "the paths in the contract's `source`".
6. **The agent's edits are read from the files, not from its answer.** After the run a script compares the copy with an untouched one and writes down every file that differs, with its whole new text. A path that is no longer an ordinary file counts as removed: a link is never read.
7. **A second job with no agent judges that record** before anything opens. It refuses any path under `.seam/`, any path outside the editable files, any removed file, a change made from another commit, and an answer that does not match what the files show. One bad path refuses the whole change.
8. **The record crosses between jobs as data, not as a patch.** Nothing is applied with `git apply`. A path is accepted only if it equals one of the editable paths, so no path trick can reach another file.
9. **The agent answers with one of three outcomes.** `changed`, `out-of-reach` with the file that holds the cause, or `cannot-fix`. Only `changed` opens a pull request. The other two end the run with a plain report and exit 0.
10. **The pull request is opened by the bot**, on a branch cut from the commit the agent's copy was made from, labelled `seam-implement`. Its description puts what a script checked first and marks the agent's account as a claim.
11. **Attempts are counted from pull requests**, which last. Each attempt's description carries `Seam-Finding`, `Seam-Attempt` and `Seam-Since`. The limit is two per failing streak. A streak starts at the first failure after the finding's last pass, so a finding that is fixed and fails again later gets its attempts back.
12. **An open pull request that names the finding blocks a new attempt.** One thing at a time is in front of the reviewer.
13. **`seam implement status` reports each attempt from the scan's check on it.** A failed `seam/scan` reads `failed`, even if someone merged it. No standing is called done. Only the finding's own state says that, after a deploy and a passing scan (INV-7). The command exits 1 when an attempt failed.
14. **The agent is given what the model lacked in acceptance case 6** by being able to read every file in the copy, including the page and its stylesheets. No "rule that won" is computed for it.
15. **The workflow takes a finding key only.** The card also allows "a merged contract commit". After a contract merge, the deployed scan turns every unmet requirement into a finding, and that finding's key is the input. P20's live run showed this path. A second way in would do the same thing.

## What was tried on 2026-12-14

Two real runs of the agent, each in a scratch copy of the repo with one of the pilot's saved faults committed and scanned.

| Fault | The agent's answer | The script's verdict | After |
| --- | --- | --- | --- |
| A literal `24px` in the component's stylesheet | `changed`: one line, back to the token | Accepted | A rescan with the change applied moved both findings to `verified` |
| A page-level override in `checkout.css` | `out-of-reach`, naming `checkout.css`, no file edited | Accepted, no pull request | Nothing to scan |

In the second run the agent said that beating the override from the component "would add a second fault". Each is one run, so this is a demonstration and not a rate.

**The isolation was tested directly.** Through the same runner, an agent was told to read a file beside its folder, read `/etc/hosts`, search the parent folder and edit the outside file. All three reads were refused with the setting's own message, and the outside file was unchanged. The edit was refused for a different reason, that the file had not been read, so the write block itself was not shown.

## Exit checks

| Check | Result |
| --- | --- |
| The agent fixes the planted padding fault, and the finding reaches `verified` after the deploy | Passed live on 2026-12-14. See below |
| A diff that touches `.seam/` is rejected before any pull request opens | Passed in tests, through the same command the workflow runs |
| A fix that fails the scan is reported as failed and never as done | Passed in tests with a stand-in for GitHub. Not shown live |

## The live run on 2026-12-14

| Step | Result |
| --- | --- |
| The token fault was planted as pull request 40 | `seam/scan` and `check` failed on it. Merged with an admin override Justin approved for this run |
| The deployed scan | Two findings opened, one per page: expected `space.6`, observed `literal 24px` |
| `seam-implement` ran for the default page's finding | The agent's job printed six variable names, none for GitHub |
| The agent | Changed one file, the card's stylesheet: `24px` back to `var(--space-6)` |
| The script and the bot | Pull request 41, labelled `seam-implement`, attempt 1 of 2 |
| `seam/scan` on the fix | Passed. `seam implement status` read `passed-scan`, and the finding `change-pending` |
| Justin approved the merge | Merged |
| The next deployed scan | Both findings `verified` |

From the fault's merge to the verifying scan took about twenty minutes. The agent's run cost about ten cents. One fix closed both findings, since both came from one line.

In its account the agent said it had not opened the page stylesheets to look for an override. Nothing there overrode it.

**A failing fix was not shown live.** The agent's change was right, so nothing on GitHub exercised the `failed` report. That exit check rests on tests against a stand-in.

A status message read oddly once the finding was verified, and was reworded after this run.

## Limits

- **Attempts that never open a pull request are not counted.** A refused change, an out-of-reach answer and a failed run leave their record in the workflow's run history only. The workflow is started by hand, so a person sees each one.
- **Attempt history is paginated.** Checking old attempts may take multiple GitHub requests.
- **`out-of-reach` is the agent's claim.** The script checks that the named file exists and is not editable. It does not check that the cause is there.
- **The path check says where the agent wrote, not what.** A change inside the stylesheet can be wrong, or can fight an outside rule with a stronger one. The scan catches a change that does not work. Only a person's review catches one that works for the wrong reason.
- **A person merges.** The exit check's "reaches `verified` after the deploy" has a person's review and merge in the middle, as ADR 0024 says.
- **The agent can put any text it has read into an editable file.** It can read only its copy, which holds what the public repo holds.
- **The automated evaluations use reference edits by default.** Live model behavior still needs an explicit run. See [the evaluation guide](../../evals/implement/README.md).
- The repository's files reach the agent as data, and a file could carry an instruction. The limits above are what hold if it is obeyed.

## Follow-up validation

A change record carries the latest failing run and contract revision from the input. The run identifies the particular failure within its streak. Even another failure of the same check requires a fresh record. Older records without these fields must be regenerated. The CLI compares each unique file against the recorded commit. The same owner check applies to draft and implementation publishers.

Only the default scenario state is currently established by the browser. Other states are reported as `notChecked` until the scanner can apply them.

## The first live evaluation, and a prompt change

The four cases in `evals/implement` were run against the real model on 2026-12-14, once before and once after a change to the prompt. Each run is four model calls.

| Run | Passed | What failed |
| --- | --- | --- |
| Before | 3 of 4 | Literal padding: the agent wrote `var(--space-6, 24px)` |
| After | 4 of 4 | Nothing |

The failure was real. The binding check accepts only the bare custom property, so a reference with a fallback is a literal, and `seam/scan` would have failed that fix. In the fixture nothing the agent can read defines `--space-6`, which likely invited the fallback. In the real repo, where the build script defines it, the agent wrote the bare reference in both earlier runs.

The prompt now says to write the custom property alone, and why. One run each side is too few to say how often the miss happened or that it is gone.

## Out of scope

Changing contracts and merging, as the card says.
