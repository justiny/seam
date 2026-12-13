# ADR 0010: Rendered checks

Date: 2026-12-13
Status: Accepted
Phase: P5

## Context

P5's card asks for a Playwright runner that opens each scenario, four assertion kinds, stable measurements, `notChecked` for a scenario that cannot load or locate its component, and a cropped screenshot for each failing observation. It leaves open how values are compared, what a missing part means, where screenshots go and how fonts are bundled.

## Decisions

1. **Playwright's library package, Chromium only, as the headless shell.** `npm view playwright` reported 1.66.0 on the day. The context options used (`viewport`, `deviceScaleFactor`, `colorScheme`, `reducedMotion`) and `--only-shell` were read from that version's types and `--help`.
2. **Each scenario gets a fresh browser context** with its viewport, a device scale of 1, its theme as the colour scheme and reduced motion. The URL is `target + route + ?fixture=<name>` (ADR 0008). The runner waits for the page's load event, for the locator, then for `document.fonts.ready`.
3. **A locator must match exactly one element.** No match within 5 seconds, more than one match, a failed navigation or a non-2xx response each put the scenario in `notChecked` with the reason, and it gets no observations (INV-6). Other scenarios still run.
4. **`style-equals-token` compares computed values.** The expected value is the token's value as the same browser computes it for the same property, read from a hidden probe element that is added and removed. So `#1f4fd8` is compared as `rgb(31, 79, 216)`, and both sides are reported in that form.
5. **`min-size` uses the part's border box** from `getBoundingClientRect`. `max-count` counts matches of the selector inside the part. `largest-text` compares computed font sizes and passes only when the part is strictly larger than every part in `than`.
6. **A part is found by `data-seam-part` on the root or inside it.** A part the page does not have fails the requirement, with `observed` saying it was not found. The contract names something the component lacks, which is a real disagreement.
7. **A token that does not resolve fails the requirement.** `seam validate` already refuses such a contract, so this is a backstop.
8. **Kinds this phase does not own leave no observation:** `token-binding` (P6), `accessible-name` and `manual` (P7).
9. **Screenshots are evidence files beside the bundle.** A failing observation's `evidence` is a file name, `<contract>--<requirement>--<scenario>.png`, and the file is written to `<out>/<run>/`. The run id is not part of `evidence`, so identical runs give identical observations. The screenshot is cropped to the part, or to the root when the part is missing.
10. **`scan` takes the render step as an argument.** The CLI passes the Playwright runner. Unit tests pass a stand-in, so the scan logic is tested without a browser.
11. **A crash in the render step fails the scan** with `scan/render-failed` and writes no bundle.
12. **`seam scan` exits 0 when the scan ran and its bundle was written,** whatever the observations say. P9 decides what a failing observation blocks.
13. **The fixture bundles Inter** (OFL-1.1, from `@fontsource/inter`, three weights, Latin subset) and names it in CSS. The build copies the files into `dist/fonts/`. This touches `examples/checkout`, which P5's card does not list; ADR 0002 left fonts to this phase.
14. **The root `tsconfig.json` gains the DOM library,** because the measuring function runs in the page.
15. **CI installs Chromium** with `npx playwright install --with-deps --only-shell chromium` before `npm run check`.

## Consequences

- The fixture yields three failing rendered observations: padding in both scenarios and the seven-item list in `checkout-long-list`.
- Tests that wait for a locator to miss take 5 seconds each.
- Text metrics can still differ between operating systems. None of the pilot's requirements depend on them.
