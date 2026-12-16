# 0043 · Current agreement

Current agreement answers three questions for one requirement. What did we sign? What did the scan observe in each scenario? Who can change the agreement today?

## Decision

Keep the inspection links from [ADR 0032](0032-inspection-and-history.md) and use the visual language from [ADR 0037](0037-v3-visual-direction.md). Show the signed statement and revision first. Place expected and observed values together under each scenario, with its status, evidence and any signed exception. A reader can see where an exception applies without treating it as permission across the component.

Show the changes to the requirement separately from current ownership and delegated rules. Following a commit tells a reader what changed at that point. Today's owners may have joined later.

Use links on wide screens and a native selector on narrow screens. Both keep the scenario and return destination in the URL. If a linked requirement has disappeared, explain what happened and offer the component overview. Silently picking another requirement could lead someone to cite the wrong agreement.

## Examples

These captures use simulated checkout data.

| Requirement | Desktop | Phone |
| --- | --- | --- |
| Padding token | [1360 px](0043/padding-binding-1360.png) | [390 px](0043/padding-binding-390.png) |
| Feature limit with a signed exception | [1360 px](0043/features-max-1360.png) | [390 px](0043/features-max-390.png) |
