# ADR 0020: Lenses screen and local proposals

Date: 2026-12-14
Status: Accepted
Phase: P15

## Context

P15's card asks for `seam-lenses` with three lenses, a history per requirement read from git, and a "Propose a change" form that outputs a JSON Patch and saves it locally. It leaves open what Canvas shows, how a source line is tied to a requirement, where a patch is saved, and what checks it.

## Decisions

1. **One page, one module, one endpoint.** `lenses.html` loads `lenses.js`, which reads `GET /api/lenses/<contract>`. That response holds the contract, its scenarios, token values, the latest scan's observations, each requirement's history and the source files. The component is `?component=<id>`, or the first contract.
2. **Canvas shows the live page, in a frame.** The address is the latest scan's target plus the scenario's route and fixture, built by the same function the scanner uses, which moved into core. The frame is the scenario's viewport size and is sandboxed to scripts and its own origin. The screen says this is the page as served now, not a picture from the scan, and names the build the scan checked. A scan saves a screenshot only for a failing check, so there is no stored picture to show for a passing one.
3. **With no scan, Canvas says no address is known.** A scenario the latest scan did not check says so, with the reason.
4. **Structure groups requirements by part.** A requirement with no part falls under "Whole component". Each shows its kind, a sentence saying what it asks, its token and the token's value, its latest observation in every scenario, and its history.
5. **A scenario with no observation reads "not checked",** never as a pass (INV-6). A failing observation that a signed exception covers says so beside the result.
6. **History comes from git.** The server reads every commit that touched the contract file and the file as each left it. A pure function in core compares them and reports, per requirement id, when it was added, changed (and which fields) or removed. Versions that predate today's schema are still read.
7. **Code marks a line only where a check recorded it as evidence.** Today that is the binding check, which records `file:line`. Nothing guesses a line for a rendered check, and the screen says so. Files are read only from inside the repo and only up to 256 KiB.
8. **The form edits the values of one requirement.** It cannot add or remove a requirement, change a kind, or touch owners, scenarios or exceptions. Those need a form of their own and are left for later.
9. **The patch is RFC 6902 with four operations:** `test`, `replace`, `add` and `remove`, applied by a small function in core. A patch from the form starts with a `test` on the requirement's id, so it applies only to the requirement it was written for, and ends by raising `revision` by one.
10. **A proposal is `{ contract, baseRevision, reason, patch }`.** The reason is required.
11. **One function checks a proposal, `checkProposal` in core.** The base revision must be current. The patch must apply. The result must pass the same contract validator and cross-file checks as `seam validate` (INV-8), keep its id, and be exactly one revision on. P16 and P17 will call the same function.
12. **Proposals are saved by the server, to `seam-proposals/` in the repo root.** The folder is ignored by git and is not under `.seam/`, so saving one changes nothing signed (INV-2). P16 reads a proposal from there to open a pull request.
13. **This amends ADR 0017, decision 14.** The server now accepts one write, `POST /api/proposals`. Every other path still refuses anything but `GET` and `HEAD`. The write needs `content-type: application/json`, which a form on another site cannot send without asking first, and the existing `Host` and `Origin` checks still apply. A body over 64 KiB is refused.
14. **A refusal says why.** A stale base is 409 and any other refusal is 422, each with the list of errors, which the form shows with their codes.

## Consequences

- The Canvas lens needs the scanned address to be reachable from the browser. Offline, the frame is empty and the rest of the screen still works.
- The live page can be newer than the latest scan. The screen states both facts and does not reconcile them.
- A saved proposal can go stale when the contract moves on. It is checked again when it is published.
- `seam-proposals/` holds the proposer's own words in plain files on their machine.
