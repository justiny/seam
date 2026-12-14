# ADR 0012: Findings, their states and the local index

Date: 2026-12-13
Status: Accepted
Phase: P8

## Context

P8's card gives the finding key, five derived states, a `GitHubPort` for GitHub reads, and `seam.db` as a SQLite cache with three tables. It leaves open what counts as a finding once it is fixed, the order in which the states apply, the shape of exceptions and dismissals, where bundles are read from, and how GitHub is reached. P7 has not been built yet; P8 depends only on P5 and P6.

## Decisions

1. **A finding is a key that has failed in at least one bundle.** The key is `<contract>/<requirement>/<scenario>/<check>`. A key that has only ever passed is not a finding. A fixed finding stays in the list as `verified`, so its history is not lost.
2. **Two steps, both pure.** `summariseFindings(bundles)` reduces bundles to one record per key: when it first failed, its latest failing observation, and its latest observation. `deriveFindings(records, context)` adds the state from open pull requests, contracts and the dismissed list. The state is computed on every read and stored nowhere.
3. **State order.** A latest observation that passes always gives `verified`. While the latest observation fails: `dismissed`, then `excepted`, then `change-pending`, then `open`. A signed decision outranks an open pull request. Nothing but a passing rescan closes a finding as fixed (INV-7).
4. **`verified` needs only a later passing bundle.** The card adds "on a build that contains the merged change". P8 does not check commit ancestry, because that needs the repo's history and a merged pull request. P11 owns deployed scans and can add it.
5. **Bundles are ordered by run id,** which starts with the UTC time.
6. **`needs-person` is neither a pass nor a failure.** It never opens or closes a finding. P7 decides how manual requirements surface.
7. **A bundle that does not observe a key leaves that finding as it was.** A scenario that was not checked proves nothing either way.
8. **Exceptions live in the contract** as `exceptions: [{ requirement, scenario?, reason }]`. Without `scenario` the exception covers every scenario. `seam validate` refuses one that names a requirement or scenario the contract does not have.
9. **Dismissals live in `.seam/dismissed.json`** as `[{ key, reason }]`. The file is optional, and when present it is validated with the other signed files. A dismissal holds until a pull request removes it.
10. **`GitHubPort` has one read: open pull requests.** A pull request names a finding with a `Seam-Finding: <key>` line in its description. The real client calls GitHub's REST API for the origin remote's repo, with a token from `GITHUB_TOKEN` or `gh auth token` when there is one. The token stays in the process and goes only to `api.github.com`. `FakeGitHub` serves tests.
11. **GitHub is optional.** With `--offline`, no GitHub remote, or a failed request, findings still load. The output says GitHub was not read and that no finding can read `change-pending`.
12. **`seam.db` uses Node's built-in `node:sqlite`.** No dependency. It ran without a flag or warning on Node 26. Tables are `bundles`, `observations` and `findings`. An observation row carries its build and contract revision (INV-5). The `findings` table holds the bundle-derived record only, never the state.
13. **`seam index rebuild` throws the index away and rebuilds it** from every bundle file under `seam-bundles/`, at any depth, or under `--bundles <dir>`. A bundle that does not validate, or a run id in two files, stops the rebuild and leaves the old index alone.
14. **`seam findings` reads the index and fails when there is none.** It does not rebuild by itself. `--json` prints the bundle count, the latest scan with its coverage, the GitHub status and the findings, sorted by key.
15. **`seam.db` and `seam-bundles/` are ignored by git.**

## Consequences

- One bundle directory should hold scans of one environment. Mixing a local scan of a branch with scans of production would let one verify the other's finding.
- The first 100 open pull requests are read. That is enough for the pilot.
- P11's `seam pull` fills `seam-bundles/`. P12 serves the same index and derivation over HTTP.
