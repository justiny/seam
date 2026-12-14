# ADR 0018: UI foundation

Date: 2026-12-13
Status: Accepted (reading the design canvas first was Justin's call)
Phase: P13

## Context

P13's card asks for UI tokens, six custom elements and a components page, and points to the Claude Design canvas as the reference. A10 says plain custom elements with no framework and no bundler.

## The reference

The canvas, "Design ↔ Code: Lenses and Drift", is a 39 MB file of thirty pages. It stays in Downloads and is not copied into the repo. Its markup and styles were read as text; nothing in it was run. The values below were counted across all thirty pages.

- Neutrals: `#111` text, `#6b6b6b` muted text, `#444` soft text, `#e6e6e6` and `#ececec` borders, `#fff` surfaces.
- Roles: `#2563eb` blue, `#6d28d9` violet, `#0f766e` teal, `#c2410c` orange.
- Type: Inter and JetBrains Mono, mostly 11, 12, 13 and 14 px; weights 500 and 600.
- Targets 44 px high, radius 6 px, a 232 px rail.

## Decisions

1. **The UI is plain JavaScript modules in `packages/ui/public/`,** loaded by the browser as written. There is no build step and no bundler (A10, ADR 0003). The card's `packages/ui/tokens.css` is therefore `packages/ui/public/tokens.css`, because `public/` is the folder the server serves (ADR 0017).
2. **The JavaScript is typechecked through JSDoc.** The root `tsconfig.json` gains `allowJs` and `checkJs` for that folder. `any` is still not used.
3. **Elements render into the page, not a shadow tree.** One stylesheet, `seam.css`, styles them all, and each element renders ordinary HTML: a real `button`, a real `a`, a real `nav`. The browser's own semantics do the accessibility work.
4. **Tokens are CSS custom properties prefixed `--seam-`,** for colour, type, space, radius and size.
5. **Colour roles follow the card:** blue for appearance, violet for behavior, teal for accessibility. Orange is "needs a person" only, and a test fails if anything else on the components page is orange.
6. **A status is a mark and a word.** The word carries the meaning and the mark's shape differs by state, so nothing depends on colour alone.
7. **`seam-shell` is the rail and the page beside it.** It links to Home, Drift, Activity, Lenses and Contract, marks the current one, and starts with a skip link. The design's search box, component switcher, agent count and avatar are left out: no phase in v0 builds what they open.
8. **`seam-button` renders a `button`, or an `a` when it has an `href`.** A disabled button stays focusable and is marked `aria-disabled`, so a keyboard user can reach it and read why. It keeps full contrast and shows a dashed edge.
9. **`seam-tabs` follows the ARIA tabs pattern.** Arrow keys move and wrap, Home and End jump, and Tab leaves the list for the panel. The canvas draws no tabs, so their look is derived from its other controls.
10. **`seam-row` is one line of a list** and sits inside an `li`. With an `href` the whole row is the link.
11. **`seam-coverage` prints scenarios checked, scenarios not checked, the build and the scan time.** It takes them as attributes, or reads them from any API response's envelope with `src`. With no scan it says "No scan yet · nothing has been checked", never a clean result (INV-6). A non-zero "not checked" count is drawn in strong text.
12. **Fonts are not bundled.** The stack names Inter and JetBrains Mono and falls back to system fonts. Seam's own UI is not measured by Seam, so identical glyph metrics across machines are not needed here.
13. **Every interactive element is at least 44 by 44 px** through one `--seam-target` token. The test measures every link, button and tab on the components page and the home page.
14. **One focus ring:** a 2 px solid outline in the text colour, on `:focus-visible`.
15. **The placeholder home page now uses the shell.** P14 onward replace its contents.

## Consequences

- The rail links to Drift, Activity, Lenses and Contract before those pages exist. They are 404s until P14 to P16 build them.
- The UI tests need a browser, so they run with the scanner's tests and add about ten seconds.
- A screen that needs a control not listed here adds it in its own phase. This is not a general component library.
