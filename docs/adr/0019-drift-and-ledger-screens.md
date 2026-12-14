# ADR 0019: Drift and Activity screens

Date: 2026-12-13
Status: Accepted
Phase: P14

## Context

P14's card asks for `seam-drift`, a list and a detail view, and `seam-ledger`, with filters for scope and for agents or people. Both carry `seam-coverage`. Both are read only. The card leaves the points below open.

## Decisions

1. **Each screen is one page and one module.** `drift.html` loads `drift.js`, and `ledger.html` loads `ledger.js`. Both read the P12 API through one small helper, `api.js`.
2. **The ledger screen is titled "Activity",** as the design canvas and the rail name it. The element is `seam-ledger`, as the card names it.
3. **One row per finding.** A finding's key is the plan's unit, so the list does not group or merge them. Rows are sorted by state: open, change pending, excepted, dismissed, verified.
4. **The chosen finding is in the address,** as `?finding=<key>`. A row is a plain link. With no choice the first row is shown.
5. **The detail shows related observations together.** Findings of the same contract and scenario whose requirements name the same part and property appear in one table. This is how the padding finding shows both its binding and its rendered observation. A requirement with no part and property shows only itself.
6. **Values come from the scan that last failed.** A verified finding says so in a sentence, since its expected and observed values are no longer current.
7. **Every state has a sentence saying why.** Change pending names the pull request and says it is verified only by a later scan. Excepted and dismissed show the signed reason.
8. **Absence is said out loud (INV-6).** With no scan, Drift says nothing is known. With no findings and a scenario not checked, it says this is not a clean result. Scenarios the latest scan did not check are listed with their reasons. When open pull requests cannot be read, Drift says a pending fix will read "open".
9. **Expected and observed are not coloured.** The canvas draws them blue and violet. Here those colours mean appearance and behavior (ADR 0018), so the two columns use the text colour.
10. **Screenshots are served by a new route, `GET /evidence/<run>/<file>.png`.** The run must be indexed and the name must be a plain `.png` name, so only files in a bundle's own folder are served. A machine that has not pulled the screenshot says so and names `seam pull`. Evidence that is a place in the source is shown as text.
11. **Ledger scope is derived from the files a change touched.** A contract or attestation file gives its component. Any other signed file is "shared files". A review takes the scope of its pull request's changes. A scan checks every contract, so it appears under each component. Git lists no files for a merge commit, so one appears only under "All", labelled "merge commit".
12. **The second filter reads "Everyone", "People", "Scripts and agents".** A scan is a script, not an agent, and v0 has no agent yet. A review entry now carries `bot`, and a change whose author name ends in `[bot]` counts as automated.
13. **Filters are toggle buttons that keep focus,** and the address keeps the filters. A status line says how many entries are shown.
14. **The rail's Drift count is the number of open findings.** `seam-shell` reads it from the API when it has the `counts` attribute.
15. **Dates and times use the reader's locale and time zone.** Tests pin both.

## Consequences

- `seam-button` gains a `pressed` attribute and a `quiet` variant, for filters.
- Each page load asks GitHub for open pull requests, once for the rail and once for Drift. That is fine for one person on one machine.
- A requirement that needs a person is not a finding, so it does not appear on Drift. P16's Contract screen is where it will show.
- Nothing here acts on a finding. Choosing a path is P17 onward.
