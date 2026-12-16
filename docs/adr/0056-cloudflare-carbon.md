# 0056 · Publish a common Carbon review on Cloudflare Pages

[Desktop review](0056/review.png) · [Phone follow-through](0056/phone.png) · [Try the pilot](https://seam-demo.pages.dev/pilot/)

The routes below changed in [0057](0057-seam-demo-at-root.md). The demo is now at the root and the pilot under `/pilot/`.

This supersedes the Cloudflare root and build instructions in [0046](0046-cloudflare-pages.md). GitHub Pages continues to serve the checkout fixture and its separate demo.

## Start with one decision

The root opens the request and measured Standard and Compact layouts. Practice tabs use the visitor’s viewport. The comparison at `/compare/` and the history at `/follow-through/` also work independently with fictional examples. The prior demo lives under `/checkout/`. Old checkout fragments such as `/#components/proposed` redirect there. Offline review folders retain their previous fragment routes.

## Publish measurements deliberately

Two reviewers need the same run ID. Running a new scan on each unrelated redeploy would make their responses incompatible. The [public snapshot](../../examples/reconciliation/public-snapshot.json) holds a complete Chromium scan of the fictional practice app, its separate row counts and a digest of the measured assets, pilot contract, scenarios and tokens. The loopback target in the bundle identifies the original measurement. It is never contacted by the hosted client.

Run `npm run pilot:snapshot` on a clean commit after installing Chromium to refresh the snapshot when the practice build or agreement changes. Review the generated diff before committing. A new run requires fresh individual responses. Existing complete discussion exports remain usable in Follow-through. The release build checks the asset digest and rejects incomplete comparisons or failure artifacts. It never looks in local evidence or participant folders.

## Deploy and verify

Use Node 26 and npm 11.19 or newer, `npm ci`, then `npm run build:cloudflare`. The build now uses locked dependencies. For the existing Pages setting `SKIP_DEPENDENCY_INSTALL=1`, the npm prebuild step runs `npm ci` on Pages. No browser or runtime credentials are required for the static build.

Deploy only `dist-cloudflare` to the existing `seam-demo` project. Verify the actual production deployment in Pages. A merged PR alone does not establish that a Git deployment ran. An authorized maintainer can publish a clean build with Wrangler, using a nonproduction branch for preview and the production branch for release, recording the actual source SHA. Roll back to the preceding successful production deployment in Pages if needed.

Open the two practice tabs, try a response, compare the fictional pair and reopen a downloaded history. Check an old checkout fragment and an unknown path. The public site serves ordinary static requests. It has no response API, analytics integration or database. The content security policy disables script connections and form submission. The file controls read data in the browser. Downloads contain participants’ words and should be shared deliberately.
