# 0038 · Dark tokens and local type

This implements the first step of [ADR 0037](0037-v3-visual-direction.md). The [desktop](0038/review.png) and [phone](0038/phone.png) captures show a simulated review. An appearance owner can distinguish a passing contract check and a signed group from two groups still needing people. The failed scan remains visible. The existing navigation and page layouts stay in place for this step.

## Font distribution

The local server and Pages demo share the same stylesheet and Latin WOFF2 files. The browser can use a system fallback for other glyphs or while a font loads. The checkout fixture keeps its own fonts. The demo permits fonts only from its own origin.

| Fontsource package | Files copied from the published package |
| --- | --- |
| [@fontsource-variable/space-grotesk 5.3.1](https://www.npmjs.com/package/@fontsource-variable/space-grotesk/v/5.3.1) | Latin variable weight, 300–700 |
| [@fontsource-variable/inter 5.3.2](https://www.npmjs.com/package/@fontsource-variable/inter/v/5.3.2) | Latin variable weight, 100–900 |
| [@fontsource/ibm-plex-mono 5.3.2](https://www.npmjs.com/package/@fontsource/ibm-plex-mono/v/5.3.2) | Latin regular and medium, 400 and 500 |

To update, use `npm pack` with the chosen version. Copy the matching normal faces from `package/files/` and the accompanying `package/LICENSE` as `<family>-OFL.txt` into [fonts](../../packages/ui/public/fonts/). Keep the explicit Pages asset list and its test in sync. No package download is needed during deployment.

## Contrast validation

The component tests read computed tokens from the browser and compare WCAG relative luminance before rounding. They cover eight text roles on the page, panel and selected surfaces, plus inverse button text at rest and on hover. The lowest text contrast is 6.66∶1 for muted text on a selected row. The lowest input edge contrast is 3.25∶1 on the same surface. Reserve the input edge colour for borders so all text meets Seam’s 4.5∶1 minimum.

Run `node --test packages/ui/src/*.test.ts` for the browser checks. The local component gallery and the Pages build under a project prefix must load all four font files without external requests.
