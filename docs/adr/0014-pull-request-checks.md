# ADR 0014: Checks on pull requests

Date: 2026-12-13
Status: Accepted (decisions 5, 8 and 9 were Justin's calls)
Phase: P9

## Context

P9's card asks for a workflow on `pull_request` that reports two checks, `seam/contract` and `seam/scan`, uploads the bundle and writes a job summary. It leaves open how the gate is expressed, what "needs a person" does, and how a pull request can go green while the fixture's planted faults are on `main`.

## Decisions

1. **The gate is a command, `seam gate <bundle | dir>`.** `seam scan` still exits 0 whenever it wrote a bundle (ADR 0010). The gate reads the bundle and exits 1 when something blocks. Keeping them apart means the bundle is always written and uploaded, even for a red pull request.
2. **The gate logic lives in core** (`gateBundle`, `gateMarkdown`), so the server and UI can use the same rule later (INV-8). The exception match is one function shared with the findings derivation.
3. **Exceptions are read from the contracts in the checkout.** On a pull request that is the candidate contract, so an exception and the code it covers are checked together, as the card says. P10's signatures are what stop a pull request excepting itself without an owner.
4. **A scan blocks on** a failing observation that no exception covers, and on any `notChecked` scenario. A scan that checked no scenario at all also blocks: it proved nothing.
5. **`needs-person` does not block.** It is listed in the summary. Otherwise every pull request would wait on a hand test after every contract revision (ADR 0013).
6. **Two jobs, named `seam/contract` and `seam/scan`.** A job's name is the check's name on GitHub. They run independently, so an invalid contract reports on both.
7. **The workflow checks out the pull request's head commit,** not GitHub's merge commit, so the bundle's build is a commit that exists on the branch. `actions/checkout@v7`, `actions/setup-node@v7` and `actions/upload-artifact@v7` were the current majors on the day; the upload inputs and its `artifact-url` output were read from that action's README.
8. **The padding fix is a pull request that stays open until P11.** `main` keeps the planted fault. `seam/scan` is therefore red on every other pull request until P11 merges the fix.
9. **The seven-feature list is covered by a signed exception,** added in that same pull request, which moves the contract to revision 4.
10. **The screenshot is in the uploaded artifact.** The job summary names the file and links the artifact. A summary cannot embed an image from an artifact.
11. **The workflow has `contents: read` and uses no secrets.**

## Consequences

- Once P10 makes `seam/scan` required, merging P10's and P11's own pull requests needs an admin override until the fix lands.
- The existing `check` workflow still runs on pull requests beside these two checks.
