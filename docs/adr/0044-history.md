# 0044 · History

A teammate tracing a change needs to distinguish a review, a commit, a merge under a rule and a scan. Keep the explicit links from [ADR 0032](0032-inspection-and-history.md) and use the shared controls and typography from [ADR 0037](0037-v3-visual-direction.md).

## Decision

Keep Decisions as the starting view. Put All activity and Saved records beside it. Group the scope and actor filters together below the view selector. Clearing a commit removes only that constraint, so a reader can widen the search without losing the path back to the agreement.

Show the event type and time beside the actor and action. Label automation in words. Keep the reviewed commit visible and say when it is unavailable. Group events by full local date, including the year. Two Sundays on December 13 can be years apart.

On phones, move the timestamp and event type above the action. Give local snapshots their own expandable panels so readers can inspect the captured rationale and reviewed commit independently of live reviews.

## Examples

These browser captures use a sample checkout and simulated GitHub responses.

| View | Desktop | Phone |
| --- | --- | --- |
| All activity | [1360 px](0044/activity-1360.png) | [390 px](0044/activity-390.png) |
| Saved records | [1360 px](0044/saved-1360.png) | [390 px](0044/saved-390.png) |
