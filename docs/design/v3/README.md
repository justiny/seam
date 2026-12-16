# Seam UI v3 — design handoff

This folder holds a visual direction for Seam's six main screens. Justin and Claude made it in a Claude Design canvas on 2026-12-15. The canvas is at https://claude.ai/code/artifact/0549e55d-cde0-4b1b-9468-163184257b21. Its row titled "Seam · v3, Shrink Code style" holds the source artboards.

The screens are static mockups. They use the real data from the scan captured at main after PR 69. Read `docs/design/experience-principles.md` and `docs/design/implementation-roadmap.md` before you build from them. This folder proposes a look. It does not add phases or change the build plan.

[ADR 0037](../../adr/0037-v3-visual-direction.md) records what Seam adopts from it. Where a mockup and the ADR differ, the ADR wins. Its section "Where the mockups give way" lists the differences.

## What is here

| Path | What it is |
| --- | --- |
| `screens/overview.html` | Overview (home). Self-contained styles. |
| `screens/review.html` | Review a proposal (`contract.html`) |
| `screens/findings.html` | Findings (`drift.html`) |
| `screens/components.html` | Components (`lenses.html`) |
| `screens/agreement.html` | Current agreement (`agreement.html`) |
| `screens/history.html` | History (`ledger.html`) |
| `screens/seam-v3.css` | Shared styles for the five screens after Overview |
| `screenshots/*.png` | Each screen at 1360 px wide, with the real fonts |

Open any file in `screens/` in a browser. The pages link to each other. The mockups load their fonts from Google Fonts. The real UI serves its own font files (ADR 0037).

## The problem it answers

The current UI is minimal to the point of losing meaning. Every section, row and status has the same weight. A review waiting on you looks like a check that passed hours ago. v3 keeps the restraint and puts weight back where it carries meaning.

1. Each page leads with a headline that states the condition, such as "1 review and 2 manual checks need you".
2. Counts are big monospaced numerals, not sentences.
3. Orange means "needs a person" and nothing else.
4. The three concern colours mark every row that belongs to a concern.
5. Detail strings split into fields: component and scenario as mono tags, reasons on their own line.
6. Repeated passing rows collapse into one group.
7. A clean state gets its own visible treatment.

## Visual language

The look comes from Justin's Shrink Code demo. It is dark, warm and typographic.

### Type

| Role | Font | Use |
| --- | --- | --- |
| Display | Space Grotesk 500/600 | Page headlines (64 px, −0.03em), section and card titles |
| UI | Inter 400/500/600 | Body, labels, buttons |
| Mono | IBM Plex Mono 400/500 | Eyebrows, big numerals, IDs, paths, metadata |

This replaces JetBrains Mono with IBM Plex Mono and adds Space Grotesk. The checkout fixture's fonts are unaffected.

### Colour

Map these onto the existing names in `packages/ui/public/tokens.css`. Each text colour passes 4.5:1 on the surfaces it sits on (INV-10). `#6B6D6F` passes only for 36 px and larger numerals. Do not use it for small text.

| Existing token | v3 value | Notes |
| --- | --- | --- |
| `--seam-color-surface` | `#0E0F10` | Page |
| `--seam-color-surface-sunken` | `#16181A` | Panels. On dark, panels sit one step lighter than the page. |
| `--seam-color-surface-selected` | `#1B1D20` | Selected row, raised card |
| `--seam-color-text` | `#EDEDEA` | Warm off-white |
| `--seam-color-text-soft` | `#CFCFCA` | Body copy |
| `--seam-color-text-muted` | `#A3A39D` | Metadata, labels |
| `--seam-color-border` | `#2A2C2F` | Panel and card edges |
| `--seam-color-border-soft` | `#26282B` | Row dividers |
| `--seam-color-border-strong` | `#3A3C40` | Pill button edges |
| `--seam-color-border-input` | `#6B6D6F` | Form fields, 3:1 against the page |
| `--seam-color-inverse` | `#EDEDEA` | Solid primary button |
| `--seam-color-on-inverse` | `#0E0F10` | Text on it |
| `--seam-color-needs-person` | `#FF8A5B` | Plus `rgba(255,138,91,0.10)` fill and `0.35` edge |
| `--seam-color-appearance` | `#8FB4FF` | Lightened for dark |
| `--seam-color-behavior` | `#BBA6FF` | Lightened for dark |
| `--seam-color-accessibility` | `#6FD3C4` | Lightened for dark |
| new: `--seam-color-pass` | `#7FD69A` | Verified, signed, passed. Plus `0.10` fill and `0.30` edge |

### Shape

- Panels and cards have 16 px corners and a 1 px edge. Inner boxes use 10–12 px.
- Buttons are pills, 44 px tall (INV-10). The primary action is solid off-white, and the rest are outlined.
- Text links end in "→" for in-app navigation and "↗" for GitHub and other external pages.
- Status is a 7 px mark plus a word. "Needs a person" uses a square mark, other states a circle and "pending" a dashed square. The word carries the meaning, as today.

## Screen by screen

The brackets name the roadmap PR that built each screen. All four have merged, so v3 restyles screens that exist.

- **Overview** [PR 2]. A headline with the viewer's count, then four stats, then a coverage bar per scenario split into passed, needs a person and excepted. "Needs you" holds cards with an orange edge. Exceptions and verified groups sit below. Navigation moves from the left rail to a top bar with counts.
- **Review** [PR 3]. The lead names the viewer's concern before any detail. The change is shown as big before and after numbers. Owner groups get a signed versus waiting bar. The decision panel keeps the account, commit and GitHub effect beside the buttons, and the buttons say whose signature they post.
- **Findings** [PR 2]. A headline states the queue. The list is grouped by derived state. The detail shows expected against observed as big numerals, with the exception's reason kept beside the observed failure.
- **Components** [PR 4]. The Structure lens is a table grouped by component part, with one column per scenario. The scenario panel shows the evidence image and the scenario facts. The code lens marks line 7 with its requirement.
- **Current agreement** [PR 4]. Requirements are a row of pill buttons. The selected requirement's sentence is large, so someone can read it aloud. Each scenario gets an expected and observed card. A scope card holds owners, rules and out-of-scope items.
- **History** [PR 4]. Entries are grouped by day. People get round initials. Scripts and agents get a dashed square, so authorship is visible at a glance. A merge under a signed rule gets its own badge and says nobody signed the merge itself.

## Guesses to check against the real data

- Components assigns each requirement a concern. The padding and price checks are appearance, `features-max` is behavior, and the rest are accessibility. Use the contract's real owner groups.
- The original Components Canvas lens embeds a live iframe. The mockup shows the scan screenshot in its place. Keep the live preview.
- Overview counts "3 need a person" as one review plus two hand-test attestations. Check that this matches how the server separates the viewer's queue from the team's.
- Some labels are new wording, such as "Run the check", "Sign for appearance" and "Merged by rule". Match them to real actions and keep the existing route names.
- Overview v3 lists the two keyboard and screen-reader items as separate cards. A tighter version would group them as one card with two scenarios.

## Approach

ADR 0037 sets the order of work. In short:

1. Replace the colour values in `tokens.css`, add the pass token and the font files, and switch the font stacks in one place. The UI has one theme, and it is dark.
2. Restyle the existing base elements in `seam.css`: `seam-shell` top bar, `seam-row`, `seam-status`, `seam-button` pills and `seam-coverage`. Then add the new pieces: stat, track bar, card, segmented control and badge.
3. Restyle one screen per PR, with the browser tests and screenshots the roadmap asks for.
4. Give the public demo's own layout a pass after the six screens.

Leave live publishing, approvals and merges out of any check.
