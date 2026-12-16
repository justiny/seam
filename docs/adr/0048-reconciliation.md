# 0048 · Give the product task its own workspace

[Run the pilot](../../examples/reconciliation/README.md) · [Reference system](0047-reference-system.md) · [Decision under consideration](../pilot/transaction-density.md)

## Decision

Let someone do the job before asking them to judge the design. Northline Finance consumes Carbon React’s table, header, row and cell components. The operator compares transfers with a separate invoice. There is no simulated Seam inbox, agent persona or request for approval. Matching a transfer has no effect on the organization's row-density policy.

Keep one dataset, one comparison and one session history across both layouts. Show the transfer ID alongside the payer in Compact. On smaller screens move the date and reference into the payer cell. Keep the full name and reference available as text. Give the row one keyboard action and move focus to its comparison. A person must confirm a match or supply a reason to hold it.

## What changes when the table becomes interactive?

The earlier isolated sample measured Carbon’s nominal large and small rows at 48 and 32 CSS pixels for single lines. The pilot uses those size options with a larger selection control, additional text and locally bundled IBM Plex Sans. In Chromium at 1360px, the first row measured 61px in Standard and 45px in Compact, including its divider. At 320px, the long Westbrook row needed 60px even in Compact. The pilot preserves a 44px minimum target. A smaller preset alone does not tell us how many entries will fit.

The denser layout meets a space-saving objective in this sample. We have no evidence yet about mistaken selections, speed or preference. An organization could reasonably decline the change even if an agent implemented the request perfectly. The reason and who accepts that tradeoff are still open.

| State | Desktop | Phone |
| --- | --- | --- |
| New batch | [1360 px](0048/start-1360.png) | [390 px](0048/start-390.png) |
| Same amount, different payer | [1360 px](0048/compare-1360.png) | [390 px](0048/compare-390.png) |
| Missing reference | [1360 px](0048/hold-1360.png) | [390 px](0048/hold-390.png) |

## Boundaries

Use the shared npm workspace and lockfile. The root npm install policy denies Carbon and Plex telemetry hooks and permits the esbuild installer. The build replaces hosted font declarations with local files and includes licenses. Tests exercise the built site on loopback and reject outside requests.

This phase adds no signed rules, scans, identity verification, research collection or hosted routes. A session log is disposable practice data. It cannot establish who authorized a product change. GitHub Pages and Cloudflare continue serving the separate checkout demonstration.
