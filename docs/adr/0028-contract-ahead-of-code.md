# ADR 0028: A contract may move ahead of the code

Date: 2026-12-15
Status: Accepted
Phase: between P22 and P23

## Context

P23's demo tells the story the last three phases built: a person states an intent, signs the requirement, and an agent changes the code until the finding is verified. Justin chose a story with no planted fault: an intent the code fails today, "the choose button is at least 48 pixels wide and 48 pixels tall".

A local trial of that story worked end to end. On the live repo it cannot run. A pull request that tightens a requirement is scanned against its own new contract. The code does not meet it yet, so `seam/scan` fails, and `main` requires that check. A signed requirement could merge only once the code already complied, or with an admin override.

The gate could not tell two things apart: the code broke the contract, and the contract moved ahead of the code. The second is what stating intent first means. P20's live run did not meet this, because its intent was one the code already met.

## Justin's decision

**Teach the gate the difference, then build the demo.** The alternatives were to merge the requirement with the admin override in the demo, or to switch the demo to the planted-fault story.

## Decisions

1. **The gate has a third outcome for a failing observation: ahead.** It sits beside failed and excepted. An observation that is ahead does not block.
2. **Ahead needs two things to be true.**
   - The pull request changes nothing outside `.seam/`. The code is then exactly the base's code, so the pull request cannot have broken anything.
   - The failing observation is for a requirement the pull request added or changed. A requirement counts as changed when anything in it differs from the contract where the branch parted from its base.
3. **Any change outside `.seam/` switches this off.** One code file in the pull request, committed or not, and every failure blocks as before. The gate says which file.
4. **A failure on a requirement the pull request did not touch still blocks.** So does a scenario that was not checked.
5. **A signed exception still comes first.** A failure an exception covers is reported as excepted, not as ahead.
6. **A new contract is ahead in every requirement.** A contract file that did not exist at the base has no earlier requirements, so all of them count as changed. A base contract that exists and cannot be read excuses nothing.
7. **Raising the revision alone changes no requirement**, so it excuses nothing.
8. **The gate is told the base by a flag**, `--ahead-of <ref>`. Without it the gate behaves exactly as before. The pull request workflow passes the branch the pull request merges into, and fetches full history so git can find where the branches parted.
9. **Nothing changes after the merge.** The deployed scan fails the new requirement and opens a finding, as INV-7 expects. The finding closes only when a later scan passes. The contract being ahead is visible as an open finding, never as a pass.
10. **The people who sign are the control.** A contract change needs every owner group. The gate's summary lists what is ahead and says each will open a finding once merged, so a signer sees what they are agreeing to leave unmet.

## What this does not weaken

- A pull request that changes code is gated exactly as before.
- `seam/signatures` is untouched. A contract change still needs its signatures.
- A delegation rule never covers a pull request that changes a signed file, so nothing merges under a rule this way.

## What was tried

- **Six cases in real git repositories**, in `packages/cli/src/gate-ahead.test.ts`: a contract-only change is clear with the changed requirement marked ahead; an untouched requirement still blocks; a change that also touches code blocks, committed or uncommitted; a new contract and a revision-only change; a base that cannot be found is an error; an exception takes precedence.
- **The demo's story in a scratch copy, with real model steps and real scans.** The intent became a change to `target-size`, from 44 to 48. The scan opened two findings at 44 pixels tall. The coding agent changed `min-height` to `48px`. A rescan verified both findings.
- **The same scratch copy through the new gate.** See the pull request for the output.

## Limits

- **`check` goes red while the contract is ahead.** Three fixture tests assert that the fixture meets its signed contract. They fail on the contract's pull request and on `main` until the code catches up. `check` is not a required check. It is the same signal as the open finding, shown a second way.
- **A branch cut while a contract is ahead inherits a failing scan.** The gate excuses only the pull request that changed the requirement. Any other branch cut from `main` before the fix lands carries the new requirement without the code that meets it, and fails `seam/scan` and `check`. This happened within the hour: [pull request 55](https://github.com/justiny/seam/pull/55), two documents, was cut during the demo's 25-minute gap on 2026-12-15 and failed both. Updating the branch from `main` once the fix had merged turned every check green. The cost grows with how long the contract stays ahead and how many people branch in that time.
- **`seam/scan` on a pull request runs the pull request's own copy of the gate.** That was already true. This ADR adds no new trust in it.
- **The comparison is with where the branch parted from its base.** A branch far behind its base is still judged by its own changes.
- **One fixture test pinned the button's height at 44.** It now accepts whatever the signed minimum yields.
