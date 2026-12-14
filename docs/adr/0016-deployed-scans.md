# ADR 0016: Deployed scans and retention

Date: 2026-12-13
Status: Accepted (the host was Justin's call)
Phase: P11

## Context

P11's card asks for a deploy of the fixture on each merge to `main`, a scan of what is deployed after each deploy and nightly, bundles kept on a `seam-bundles` branch, and `seam pull`. It names no host.

## Decisions

1. **The host is GitHub Pages,** at `https://justiny.github.io/seam`. No new account and no secret. `actions/configure-pages@v6`, `actions/upload-pages-artifact@v5` and `actions/deploy-pages@v5` were the current majors on the day; their inputs were read from each README.
2. **The fixture's URLs are relative.** Pages serves the site under `/seam/`, so root-absolute URLs would miss. This amends ADR 0002, which chose root-absolute URLs.
3. **The page is built as `checkout.html`,** not `checkout/index.html`. A static host serves `/checkout` from `checkout.html` with no redirect. A directory would redirect to `/checkout/` and shift every relative URL. The local server maps the path the same way.
4. **Two workflows.** `pages.yml`, named `deploy`, builds and deploys on each push to `main`. `seam-deploy.yml` scans after each successful deploy, nightly, and on request.
5. **The deployed build is judged by its own commit.** The scan reads the SHA from `seam-build.json`, checks that commit out beside the default branch, and scans with the signed files and stylesheet as they stood there. The scanner code itself comes from the default branch.
6. **After a deploy the scan waits,** up to two and a half minutes, for the served build to report the commit that was deployed.
7. **`rollout: pending` is a field on the bundle.** `seam scan --latest <dir>` compares the scanned contracts with those in a checkout of the default branch. A higher revision there, or a contract the build does not have, sets it. Findings ignore it: the build was judged by its own contract, so a newly merged contract never reads as drift.
8. **Bundles are kept at `bundles/YYYY/MM/DD/<run>.json`** on the `seam-bundles` branch, with screenshots in `bundles/YYYY/MM/DD/<run>/`. The date is the run's UTC date. The job fails before writing when the path exists.
9. **The `seam-bundles` branch is created once by hand,** as an orphan with a README. The workflow only ever adds to it.
10. **The deployed scan job needs `contents: write`** to push to that branch. It is the only Seam workflow that writes to the repository. It never writes under `.seam/` or to `main`, which is protected.
11. **A failing observation does not fail the deployed scan job.** The job's work is to record. Findings are where a failure shows. The gate still writes the job summary.
12. **`seam pull [--remote <name>]`** fetches `seam-bundles`, copies bundle files that are not already in the local `seam-bundles/` folder, and rebuilds the index. A file already present is never fetched again, because a bundle is immutable.
13. **`verified` still needs only a later passing bundle** (ADR 0012, decision 4). A deployed scan passes only on a build that contains the fix, so commit ancestry is not checked separately.

## Consequences

- The deployed site is public, like the repo.
- A nightly scan of an unchanged deploy adds a bundle each night. They differ only in run id.
- ADR 0014 said the padding fix merges in this phase. It merges after the first deployed scan has recorded the fault, so the finding has something to be verified against.
