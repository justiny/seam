# 0037 · Adopt the v3 visual direction

Date: 2026-12-15
Status: Accepted (theme, fonts and the demo were Justin's calls)

## Why

Every section, row and status in the current UI has the same weight. A review waiting on you looks like a check that passed hours ago. The [experience principles](../design/experience-principles.md) ask the question, consequence and responsible person to carry the strongest type. The current look does not do that.

The [v3 handoff](../design/v3/README.md) holds six static mockups and their screenshots. This ADR records which parts of it Seam adopts. It changes how the existing screens look. It adds no phase, route, API or data, and it leaves the build plan, signing policy and research protocol alone.

## Decision

1. **Seam's UI has one theme, and it is dark.** The v3 values replace the light values under the existing token names in `packages/ui/public/tokens.css`. There is no light variant and no switch. The light values remain in Git history.
2. **Three typefaces, each with one job.** Space Grotesk sets page headlines and section and card titles. Inter sets body, labels and buttons. IBM Plex Mono sets eyebrows, big numerals, IDs, paths and metadata, and replaces JetBrains Mono. The checkout fixture's fonts do not change.
3. **Seam serves its own font files.** The woff2 files live under `packages/ui/public/` and load through `@font-face`. All three families use the SIL Open Font License, and its text ships beside them. No page requests a font from another host. This supersedes decision 12 of [ADR 0018](0018-ui-foundation.md).
4. **Each page leads with a headline that states the condition,** such as "1 review and 2 manual checks need you". Counts are big monospaced numerals. Build IDs, paths and times stay in quiet mono metadata.
5. **Orange still means "needs a person" and nothing else.** The mockups also use it for link hover, the brand mark, an observed failing value under an exception and a marked code line. None of those is adopted. The test that fails when anything else is orange stays.
6. **The concern hues stay blue, violet and teal,** lightened for the dark surface. A concern mark sits on every row that belongs to a concern.
7. **Green is a new role: pass.** It marks verified, signed and passed. It needs a token, `--seam-color-pass`, and it is always paired with a word.
8. **Navigation moves from the left rail to a top bar.** The labels, routes, order, skip link and current-page mark stay as [ADR 0029](0029-ui-foundations.md) set them. Findings and Reviews show a count. This supersedes the rail in decision 7 of ADR 0018.
9. **Shape.** Panels and cards have 16 px corners and a 1 px edge, and inner boxes 10 to 12 px. Buttons are pills. The primary action is solid off-white and the rest are outlined. A text link ends in "→" inside Seam and "↗" for GitHub and other outside pages.
10. **Status is still a mark and a word.** "Needs a person" has a square mark, "pending" a dashed square and every other state a circle. The word carries the meaning.
11. **Detail strings split into fields.** Component and scenario are mono tags and a reason gets its own line. Repeated passing rows collapse into one group that keeps each row's link and state ([ADR 0030](0030-overview-and-findings.md)). A clean state gets its own visible treatment, different from an unknown one.
12. **The public demo inherits the look.** It keeps sharing `tokens.css` and `seam.css` ([ADR 0036](0036-pages-demo.md)). Its content security policy gains `font-src 'self'` and nothing else.

## Colour

Each text colour is at least 4.5:1 on the page, panel and selected surfaces (INV-10). The measured ratios against the page are in the last column.

| Token | Value | Use | Ratio |
| --- | --- | --- | --- |
| `--seam-color-surface` | `#0E0F10` | Page | |
| `--seam-color-surface-sunken` | `#16181A` | Panels, one step lighter than the page | |
| `--seam-color-surface-selected` | `#1B1D20` | Selected row, raised card | |
| `--seam-color-text` | `#EDEDEA` | Headlines, primary text | 16.4 |
| `--seam-color-text-soft` | `#CFCFCA` | Body copy | 12.3 |
| `--seam-color-text-muted` | `#A3A39D` | Metadata, labels | 7.6 |
| `--seam-color-border` | `#2A2C2F` | Panel and card edges | |
| `--seam-color-border-soft` | `#26282B` | Row dividers | |
| `--seam-color-border-strong` | `#3A3C40` | Pill button edges | |
| `--seam-color-border-input` | `#6B6D6F` | Form field edges | 3.7 |
| `--seam-color-inverse` | `#EDEDEA` | Solid primary button | |
| `--seam-color-on-inverse` | `#0E0F10` | Text on it | 16.4 |
| `--seam-color-needs-person` | `#FF8A5B` | Needs a person | 8.3 |
| `--seam-color-appearance` | `#8FB4FF` | Appearance | 9.3 |
| `--seam-color-behavior` | `#BBA6FF` | Behavior | 9.2 |
| `--seam-color-accessibility` | `#6FD3C4` | Accessibility | 10.8 |
| `--seam-color-pass` (new) | `#7FD69A` | Verified, signed, passed | 11.0 |

Orange and green each have a 10% fill and a 30 to 35% edge for cards and badges.

`#6B6D6F` is 3.7:1 on the page and falls to 3.3:1 on a selected row. Use it for form field edges and for numerals of 36 px and larger, such as a zero count. Never use it for small text.

## Where the mockups give way

The mockups are examples. Where one disagrees with an invariant or an earlier ADR, the earlier rule wins.

- **Target size.** The segmented controls and small pills are 36 px tall. Every interactive target is 44 by 44 px (INV-10).
- **Small faint text.** The code view's line numbers use `#6B6D6F` at 13 px. They use the muted text colour.
- **"Run a scan".** The top bar's button has nothing behind it. The server has no such action, and Overview tells people to run `npx seam pull`. It is left out, as ADR 0018 left out the canvas controls that opened nothing.
- **Canvas lens.** The mockup shows a scan screenshot where the live preview sits. The live preview stays, and captured evidence is labelled with its build and time ([ADR 0032](0032-inspection-and-history.md)).
- **Concerns per requirement.** The mockup guesses each requirement's concern. The contract's owner groups decide.
- **Overview's count.** "3 need a person" adds one review to two hand tests. The server separates the viewer's queue from the team's (ADR 0030), and the headline counts only what the server attributes to the viewer.
- **New wording.** "Run the check", "Sign for appearance" and "Merged by rule" are proposals. Each maps to an existing action or is dropped. Route names do not change.
- **Narrow screens.** The mockups were drawn at 1360 px. The 390 by 844 behaviour in ADR 0029 still holds, and the 64 px headline steps down.

## Order of work

1. Replace the token values, add the pass token and the font files, and switch the font stacks in one place.
2. Restyle the base elements in `seam.css`: the `seam-shell` top bar, `seam-row`, `seam-status`, `seam-button` and `seam-coverage`. Add the new pieces: stat, track bar, card, segmented control and badge. Each appears on the components page in every state.
3. Restyle one screen per pull request: Overview and Findings, then Review, then Components, Current agreement and History.
4. Give the demo's own layout a pass after the six screens.

Each pull request runs `npm run check`, the wide and narrow browser tests and the accessibility checks, and includes screenshots. Live publishing, approvals and merges stay out of every check.

## Consequences

- The browser tests that find the rail by `.seam-rail` and `.seam-rail-count` change with the shell. What they assert stays: the current screen is marked, the skip link is the first stop, and the count is of open items.
- The screenshots in ADRs 0029 to 0033 show the earlier look. They are a record of those changes and are not retaken.
- The repository gains binary font files. An update to a typeface is a commit.
- Between steps 2 and 3 a screen can carry the new colours and type with its old layout. That is expected and is not a release state.
- A light theme later means a second value for every colour token and a second contrast pass. Nothing here prepares for it.
