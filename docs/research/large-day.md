# A large-company day in the current screens

Date: 2026-12-17

Seam has been built and shown with one component, one contract and one person. This note records what the same screens do with a large design system's volume. It is an observation, not a design. It adds no phase and changes no plan.

## How to see it

Run `npm run large-day` and open http://127.0.0.1:4190. Run `node packages/ui/src/large-day.ts --report <folder>` to measure every screen again and save screenshots.

The generator in `packages/ui/src/large-day.ts` builds a fictional company and loads it into the real server and the real pages. Nothing is mocked in the browser. Every person, component, scan and pull request is invented, and it is the same on every run.

## The day

| What | How many |
| --- | --- |
| Components, each with a signed contract | 84, across six product areas |
| Scenarios | 168, of which 14 did not run |
| Checks in the latest scan | 770, of which 90 failed |
| Open findings | 83 |
| Findings that share one measurement, 20px of padding where 24px is agreed | 70, of which 67 are open |
| Open pull requests that change a signed file | 17, one of which changes 12 contracts |
| Pull requests waiting for the viewer | 8 |
| Merged changes to signed files in the last month | 140, plus 36 merges a bot made under a rule |

The viewer is Maya. She is one of two people who sign for appearance in four of the six product areas.

## What held

- **Nothing broke.** Every screen loaded with no errors and no sideways scrolling, at 1360 and 390 px wide.
- **Overview's headline was right.** It read "8 reviews need you", counting only what the server attributes to Maya.
- **Reading one review still works.** The twelve-contract pull request names the viewer's concern and lists each owner group.
- **It was fast here.** The slowest screen was ready in about a second. That is with an in-memory stand-in for GitHub, so it says nothing about real network time.

## Where it breaks down

Lengths are in screens: how many times the page fills a 900 px tall window.

| Screen | Length at 1360 px | Length at 390 px | Links and buttons |
| --- | --- | --- | --- |
| Overview | 26 | 43 | 140 |
| Findings | 13 | 19 | 103 |
| Reviews | 2 | 4 | 23 |
| One review, twelve contracts | 6 | 8 | 24 |
| Components | 3 | 6 | 116 |
| History | 33 | 62 | 327 |

1. **Overview buries the work it announces.** The headline says eight reviews need Maya. The list of them starts twelve screens down, under a coverage table with one row for each of 154 scenarios.
2. **Four measurements are shown as 83 findings.** One padding fault produced 67 of the open rows, two per component, in alphabetical order. Nothing says they share a measurement, and each would be opened and fixed on its own. Grouped by requirement, expected value and observed value, the 83 rows are four groups.
3. **Findings cannot be narrowed.** There is no way to see only one product area, one concern or the viewer's own components.
4. **Reviews does not say which ones are yours.** Overview knows eight of the seventeen need Maya. The Reviews list shows all seventeen alike, with a file path under each title.
5. **One decision that spans twelve contracts reads as twelve.** The review repeats the same 44 to 48 change twelve times over six screens. The Reviews list gives it the same weight as a one-contract change.
6. **Every component is a button in a row.** Components opens on the first name in the alphabet and shows 84 buttons before any content. History shows 85 scope buttons before its first entry. Neither has search or grouping.
7. **History is a month in one page.** It is 33 screens long, with 327 links and buttons to step through by keyboard.
8. **Orange stops meaning "you".** On the twelve-contract review all three owner groups are marked "Needs a person" in orange. Only one of them is waiting for the viewer.
9. **Overview asks GitHub about every open pull request.** It made 23 requests to draw one page. Against the real GitHub that is slow, and it grows with the queue.

## What this suggests

The ideas Seam already has are the right ones, and three of them are missing from these screens.

- **Route by concern everywhere.** Overview does it. Findings, Reviews and History do not.
- **Group by cause.** Sixty-seven open findings with one measurement are one decision. So is one proposal that edits twelve contracts.
- **Let rules absorb the routine.** Thirty-six bot merges under signed rules sit in History as single lines among everything else. Nothing shows how much a rule has handled, or lets a person offer the 67-finding fix to a rule.

The [findings-by-cause sketch](../design/sketches/findings-by-cause/index.html) tries the second idea on this same data. The Findings screen now folds findings that share a measurement ([ADR 0059](../adr/0059-findings-by-shared-measurement.md)), which takes it from 12.5 screens to 2.3.

Summaries should come before lists, and a long list needs a way to narrow it. Coverage for 154 scenarios is a number and its exceptions, not 154 rows.
