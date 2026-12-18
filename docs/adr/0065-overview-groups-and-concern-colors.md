# 0065 · Group the Overview by component, and colour a finding by its owner group

Date: 2026-12-18
Status: Accepted (Justin asked for groups, paging and colour, and chose the mapping below)

## Context

The Overview drew one coverage bar per scenario and listed every open finding. On the Carbon example that was 540 bars and 48 rows: about 48 screens. It was also nearly all grey and white, because the palette's colours are tied to things that example does not have: manual checks, signatures and reviews.

## Decision

1. **Coverage is one line per component.** Each line counts the component's checks across all its scenarios and links to its Components page. Per-scenario results stay on that page.
2. **Components sit in three groups**, worst first: with failed checks, waiting on a manual check, nothing open. A failure a signed exception covers does not put a component in the first group. The first group with anything in it is open; the others wait behind their counts.
3. **A group shows eight components at a time**, with Previous and Next. The Overview's findings list is paged the same way.
4. **A pass is green** in the bars, in the passed count and on the last group's mark. A failure stays hatched, so it reads without colour. Orange still means "needs a person" and nothing else.
5. **A finding row carries its owner group's colour**, by the kind of check:

| Check kind | Owner group |
| --- | --- |
| `token-binding`, `style-equals-token`, `largest-text`, `max-count` | appearance |
| `min-size`, `accessible-name`, `axe` | accessibility |
| `manual` | behavior |

Justin named token and style checks as appearance, size, name and axe checks as accessibility, and manual checks as behavior. `largest-text` and `max-count` were not named; they are placed with appearance because both describe how the component looks.

The mapping is presentation only. It lives in the screens, it colours a label, and it decides nothing: who must sign is read from the owners file.

## Consequences

A manual check is always shown as behavior, though a manual check can be about anything. [0066](0066-requirement-concern.md) lets a requirement name its own group, and the mapping here is then only the fallback.
