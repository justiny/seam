# ADR 0017: The local server

Date: 2026-12-13
Status: Accepted
Phase: P12

## Context

P12's card asks for `seam serve`, a read API over the loader and the index, a ledger, an envelope on every response, static serving of the UI, and a refusal for requests from another host. It leaves the envelope's exact shape, the ledger's sources and the refusal rule open.

## Decisions

1. **The server is Node's `node:http`,** bound to `127.0.0.1`, on port 4174 unless `--port` says otherwise. No dependency.
2. **Every API response is `{ contractRevision, latestScan, coverage, data }`,** or the same envelope with `error` in place of `data`. A 404 carries the envelope too.
3. **`contractRevision` is a map of contract id to revision.** A repo can hold several contracts, and one number could not speak for them.
4. **`latestScan` is `{ run, build, time }`,** with the time read back from the run id. It and `coverage` are `null` when nothing has been indexed. The server does not fail without an index: findings are an empty list and coverage lists every scenario as not checked (INV-6).
5. **The findings read moved into core** as `readFindings`. `seam findings` and the server both call it, so they cannot disagree (INV-8). It takes a GitHub port, the word `offline`, or nothing.
6. **A finding's key holds slashes,** so `/api/findings/` treats the rest of the path as the key. Encoded and plain slashes both work.
7. **`/api/bundles/latest` returns the newest bundle whole,** read from the file the index names.
8. **`/api/coverage` lists every scenario in the signed list** with whether the latest scan checked it, and the reason when it did not.
9. **The ledger has three kinds of entry:** `change`, a commit that touched `.seam/`, from `git log`; `review`, from the pull request each such commit belongs to; and `scan`, from the index. They are sorted newest first.
10. **`GitHubPort` gains `pullRequestsForCommit`.** What GitHub says about a commit is kept in memory for the life of the process, because merged history does not change.
11. **With GitHub unreachable the ledger still loads.** It reports `reviews: { status: "unavailable", reason }` and leaves reviews out altogether, never half-listed. Changes carry no pull request link.
12. **The token stays in the server process.** `seam serve` reads it from `GITHUB_TOKEN` or `gh auth token`, as `seam findings` does, and hands the server a GitHub port. The server never sees the token itself and no response includes it.
13. **A request from another host is refused three ways.** The socket listens on `127.0.0.1` only. A `Host` header other than `127.0.0.1:<port>` or `localhost:<port>` gets 403, which stops a web page elsewhere reaching the server through a DNS name that points at this machine. An `Origin` header from anywhere else gets 403, and no response invites other origins in.
14. **The server answers `GET` and `HEAD` only.** Anything else is 405. Write endpoints are out of scope.
15. **Static files come from `packages/ui/public/`.** A placeholder page links to the API until P13 builds the UI. A path that leaves that folder is a 404.

## Consequences

- The ledger makes up to two GitHub requests per signed commit the first time it loads. The pilot has seven such commits.
- The ledger's author names come from `git log`. They leave the machine only if someone exposes the server, which it refuses.
- P13 may move or replace the static folder. The server takes it as an option.
