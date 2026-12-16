# 0057 · Serve the Seam demo at the Cloudflare root

Date: 2026-12-16
Status: Accepted (Justin asked for the Seam demo to be the main app)

This supersedes the routes in [0056](0056-cloudflare-carbon.md). Its snapshot, build and release rules still apply.

## Decision

| Path | Serves |
| --- | --- |
| `/` | The Seam demo: Overview, Findings, Reviews, Components and History |
| `/pilot/` | The Carbon pilot review |
| `/pilot/compare/` | Compare responses |
| `/pilot/follow-through/` | Follow-through |
| `/practice/` | The practice app, unchanged |

The demo's files stay in `/checkout/`. The root page loads them from there, so the pilot keeps `/tokens.css` and `/fonts/` at the root. The demo's navigation ends with a Carbon pilot link, and the pilot's navigation ends with a Seam demo link.

`_redirects` sends `/checkout/` to `/`, `/compare/` to `/pilot/compare/` and `/follow-through/` to `/pilot/follow-through/`. Browsers keep the fragment, so an old link such as `/checkout/#components/proposed` opens the same screen at the root. The pilot no longer forwards demo fragments, because the demo now answers them at the root.

## Consequences

Links to the pilot at `/` now open the demo. The pilot is one click away in the demo's navigation. The local server used in tests does not read `_redirects`, so the test checks that file's contents. Check the redirects on the deployed site after each release.
