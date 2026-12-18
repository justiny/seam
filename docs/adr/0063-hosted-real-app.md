# 0063 · Host the real screens, read-only, in place of the demo

Date: 2026-12-18
Status: Accepted (Justin asked for the hosted site to be the actual app, with no fictional demo)

This supersedes the routes in [0057](0057-seam-demo-at-root.md) and the pilot pages [0056](0056-cloudflare-carbon.md) put on the site. The Cloudflare project, its build command and its release rules in [0046](0046-cloudflare-pages.md) still apply.

## Context

The hosted site showed a hand-written demo with invented data and the reconciliation pilot's review pages. The local app had moved on, and the demo had to be kept in step with it by hand. Justin wants one thing to look at: the real screens over real data.

The real screens need a server. It reads `seam.db`, the git history and GitHub, and it holds a token. None of that can run on a static host, and a public page must not hold a token.

## Decision

The hosted site is the local app's own pages, scripts and styles, served over saved answers.

The site shows one project: the scan of IBM Carbon's React library ([0062](0062-scan-unmarked-code.md)), at `/`, with Overview, Findings, Reviews, Components and History. `/carbon/*`, `/checkout/*`, `/pilot/*`, `/practice/*`, `/compare/` and `/follow-through/` redirect to `/`.

A first draft also showed Seam's own repo, with a link to switch between the two. Justin found the pair confusing: Seam's own repo is one made-up pricing card, so it was the fictional example again under a real name, and nothing said either project was an example. It was dropped.

1. **A snapshot is what the real server answered.** `packages/ui/src/snapshot.ts` starts the server on the Carbon workspace, asks it every question the screens ask, and writes each answer to a file under `packages/ui/snapshots/carbon/`. It also saves every screenshot an answer points at. Nothing is invented.
2. **Two things are left out of a snapshot.** The server is given no GitHub, so no answer says who the viewer is or that they may sign. Proposals saved on the machine are dropped, because they are one person's drafts.
3. **The snapshot is committed.** Cloudflare's build cannot build Carbon's Storybook, so it only copies files. `npm run snapshot` refreshes it on a machine that has the Carbon workspace. This follows the precedent in 0056.
4. **Every screen says it is an example.** A page that carries `<meta name="seam-example">` opens with that tag's sentence: whose project this is, that it is read-only, and that a reader's own project is seen by running Seam in its repository.
5. **The screens have one hosted switch.** A page that carries `<meta name="seam-snapshot">` reads saved answers from the folder the tag names, and refuses every write before sending it. The build adds the tag. The local app has no tag and behaves as before.
6. **The page may connect only to itself.** The content policy allows `connect-src 'self'` for the saved answers and nothing else. The Carbon scan checked an address on the scanning machine, so the Components preview says so instead of showing a frame.

The demo's and the pilot's code, records and tests stay in the repo. GitHub Pages still serves the checkout fixture and the demo beside it, because the deployed scans target that fixture.

## Consequences

The hosted site is as old as its last snapshot, and Carbon is pinned at one commit. Each screen already shows the build and the time of the latest scan, and that is the only date on the page. A merge to `main` does not refresh it.

The Carbon project has no GitHub remote. The server used to report that as GitHub being unavailable, which put "Review assignments unavailable" at the top of the first screen. A repo with no remote has no pull requests, and that is known, so the server, the CLI and the MCP server now answer "ok" with an empty list. "Unavailable" is kept for a GitHub that exists and did not answer.

The snapshot holds what the public repo and its public pull requests already show: commit authors' names and GitHub logins. A test fails the build if an email address or a signed-in viewer appears in it.

## Not done

- A way in for a reader's own project. Seam has no setup command yet; that is the next piece of work.
- A hosted address for Carbon's Storybook, so its preview could show a frame.
