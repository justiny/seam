# 0055 · Tighten the local app to the V3 layouts

Date: 2026-12-16
Status: Accepted (Justin asked for it after the review that led to 0054)

| View | Screenshot |
| --- | --- |
| Overview | [1360 px](0055/overview.png) |
| Review | [1360 px](0055/review.png) |
| History | [1360 px](0055/history.png) |
| History and Review on a phone | [390 px](0055/phone.png) |

## Context

The local app followed the V3 screens (0037) in structure but had picked up weight the
mockups do not have: a bordered breadcrumb and coverage band under the nav on every page,
status badges in tracked uppercase mono, pill buttons used for plain navigation, a brown
fill behind the decision panel, the same change stated twice on a review, and a History
list with a timeline rail and a boxed filter bar but no mark for who acted.

## Decision

- **Shell.** The breadcrumb and scan facts become one quiet mono line above the headline.
  No band, no border.
- **Status.** A mark and a plain word in the body face. Orange still means only "needs a
  person".
- **Links and buttons.** A `seam-button` that only goes somewhere renders as a text link
  with an arrow (→ in the app, ↗ outside, ← back). Pills are for actions and filters.
- **Overview.** "Review proposal" is the one solid button. "Manual checks due" leads the
  figures and is orange only when above zero. The scan facts under the bars are one line.
- **Review.** One eyebrow line names the pull request, author, base and commit. When the
  comparison already states a single change, the per-field table sits behind a "Field by
  field" disclosure. The decision panel keeps its orange border, loses the fill, and shows
  the account and full commit on one line.
- **History.** Each row leads with who acted: a round mark for a person, a dashed square
  for a script or agent. The rail is gone, each day is one panel, the filters are unboxed.

## Not adopted

- The breadcrumb line stays, so a review still shows two small lines above its title.
- The full commit id stays on the decision panel: it is what the signature binds to.
- History keeps its links under each entry rather than in a right-hand column.

## Consequences

Three tests changed with the layout: the review eyebrow text, the order of the Overview
figures, and the element used to prove the mono face loads (status is no longer mono).
Text, targets (44 px) and contrast rules are unchanged.
