# 0054 · One decision from queue to record in the public demo

Date: 2026-12-16
Status: Accepted (Justin asked for the rebuild after a review of the demo against the V3 mockups)

| View | Desktop | Phone |
| --- | --- | --- |
| Overview | [1360 px](0054/overview-1360.png) | [390 px](0054/overview-390.png) |
| Review, before deciding | [1360 px](0054/review-1360.png) | [390 px](0054/review-390.png) |
| Review, as the record | [1360 px](0054/record-1360.png) | [390 px](0054/record-390.png) |
| History | [1360 px](0054/history-1360.png) | [390 px](0054/history-390.png) |

## Why

The demo took the V3 colours and type ([ADR 0045](0045-demo.md)) and none of the V3 screen layouts. Every screen was a question, a paragraph and two panels of prose. Nothing said where to look first. The decision had no single home: a visitor answered on Reviews and was sent to History to see one line.

## Decision

The demo follows one item through three states: it needs you, you decided, someone follows up. The story, the people and the numbers are unchanged. Routes are fragments, as before.

1. **Overview is the queue.** The headline states the condition: "1 review needs you", then "Nothing needs you". One card carries the item, the three heights and the only primary button. Work waiting on others and the open finding sit below it. Coverage comes last.
2. **The navigation follows [ADR 0037](0037-v3-visual-direction.md):** Overview, Findings, Reviews, Components, History. Findings and Reviews show a count. The Reviews count is orange while it waits for the visitor and falls to zero when they respond.
3. **Reviews is one page in a fixed order.** Whose signature is asked for, what changes as signed → proposed, the reasons in each person's own words, then the decision. Owner groups and evidence stay beside it. The reasons are labelled Why now, Alternative, Tradeoff, Unresolved and Not known, so a gap is visible.
4. **A request for changes needs a reason.** A signature may carry a comment. A missing comment reads "No comment recorded". The demo never writes one for the reviewer.
5. **The same page becomes the record.** After a response, the decision panel shows the visitor's words, who follows up and what reopens the question. The page no longer jumps to History.
6. **A response can be withdrawn, and the trail only grows.** Withdrawing adds an entry. No earlier entry changes.
7. **History says where the agreement stands before it lists events:** what is in effect, what is proposed and what nobody has established. Entries are grouped by day. A person has a round mark and a script a dashed square.
8. **Waiting for someone else is not orange.** Noor's pending signature has the dashed "waiting" mark. Orange stays with the visitor's own queue.
9. **The bar under the navigation is gone.** The fictional-demo notice and Restart sit in a footer on every screen.
10. **The Research screen is removed.** It described a separate fictional study and was not part of the decision. This supersedes the last sentence of ADR 0045's decision. Old `#research` links open Overview.

## What stays

- The asset list, local fonts and content security policy ([ADR 0036](0036-pages-demo.md), [ADR 0046](0046-cloudflare-pages.md)).
- The Components illustration measures its own geometry, with its type fixed (ADR 0045).
- Responses live in the tab and clear on reload. Nothing is signed, published or merged.
- 44 by 44 px targets, 4.5:1 text contrast and no page-wide scroll at 320 px (INV-10). `pages.test.ts` checks these on every screen and on the record state.

## Not decided here

- The local app (`packages/ui/public`) keeps its breadcrumb bar and its extra Overview sections. It is closer to the mockups than the demo was and is a separate change.
- The reconciliation pilot's comparison and follow-through pages have no V3 mockup. The record and trail here are one reading of that language, not a design for those pages.
