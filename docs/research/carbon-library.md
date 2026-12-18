# Seam against a real library: IBM Carbon

Date: 2026-12-18

Seam has been built on one fixture component, and tested for volume with [84 invented ones](large-day.md). This note records the first run against code Seam did not write: IBM Carbon's React library, at the commit of the release this repo already installs. It is a feasibility spike. It adds no phase and signs nothing. Carbon's maintainers have agreed to none of the requirements used here.

## How to see it

```sh
# Once: fetch Carbon at @carbon/react 1.122.1 and build its Storybook. About 12 minutes and 2.1 GB.
git init .targets/carbon && cd .targets/carbon
git remote add origin https://github.com/carbon-design-system/carbon.git
git fetch --depth 1 origin a2cee90e7ac2c531ba390be017ba1dcbb110ae21 && git checkout FETCH_HEAD
corepack yarn install --immutable && corepack yarn build
(cd packages/react && corepack yarn storybook:build)
cd ../..

node examples/carbon-library/serve.ts &          # the built Storybook, as plain files on port 4188
node examples/carbon-library/stage.ts --all      # a Seam workspace in .targets/carbon-workspace
cd .targets/carbon-workspace
node ../../packages/cli/src/bin.ts scan --target http://127.0.0.1:4188 --out seam-bundles \
  --build a2cee90e7ac2c531ba390be017ba1dcbb110ae21
node ../../packages/cli/src/bin.ts index rebuild
node ../../packages/cli/src/bin.ts serve --port 4189
```

Everything under `.targets/` is ignored by git. None of Carbon's code is copied into this repo. Leave out `--all` to stage only the ten hand-written contracts.

The numbers below are from the first run, before [ADR 0062](../adr/0062-scan-unmarked-code.md) removed three of the assumptions it found. "After the fixes" says what changed.

## What was run

| What | How many |
| --- | --- |
| Component folders in Carbon's React package | 147 |
| Stories in its built Storybook | 530, under 135 titles |
| Contracts written by hand | 10, with 29 requirements, each checked at 1280 and 390 px wide |
| Contracts generated, one per remaining title | 134, each with one requirement: axe finds nothing |
| Scenarios | 540 |

The hand-written contracts are in [`components.ts`](../../examples/carbon-library/components.ts). Their numbers come from Carbon's published sizes and from the WCAG 2.2 minimum target size of 24 by 24 px. They stand for what a team adopting Carbon might sign.

## What happened

| Measure | Result |
| --- | --- |
| Scenarios checked | 540 of 540 |
| Time for the whole scan, on one laptop | 4 minutes 22 seconds, about half a second a scenario |
| Checks | 578: 528 passed, 50 failed |
| Bundle size | 215 KB, plus 1.6 MB of failure screenshots |
| Slowest screen to load with the result | 1.0 second |

### The ten hand-written contracts

Fifty of 58 checks passed. The eight that failed are four things, each seen at both widths.

| Component | Requirement | Observed | What it is |
| --- | --- | --- | --- |
| Link | Target at least 24 by 24 | 26.48 by 18 | A real measurement. Whether it matters is the team's call: WCAG exempts links inside a sentence. |
| Checkbox | Label at least 24 px tall | 128.09 by 20 | A real measurement, with the same caveat about spacing. |
| Button | Fill is bound to `button-primary` | not declared | Seam's limit. The fill is declared on `.cds--btn--primary`, and a part has one selector. |
| Tile | Padding is bound to `spacing-05` | another custom property | Seam's limit. Carbon sets padding through a component-level variable. |

The rendered checks on the same two properties passed: the button's computed fill and the tile's computed padding both equal the token's value.

### Every story

Forty-two of the 520 generated scenarios failed axe. The Findings screen folded them by rule.

| axe rule | Stories it failed in |
| --- | --- |
| label-content-name-mismatch | 10 |
| aria-required-children | 11 |
| empty-table-header | 11 |
| nested-interactive | 3 |
| color-contrast | 2 |
| landmark-unique | 2 |
| label | 2 |
| label-title-only | 2 |
| heading-order, aria-valid-attr-value | 1 each |

Three stories failed two rules, so the column adds up to 45. These are axe's findings on whole stories. A story composes components to show them off, so a finding belongs to the story until someone traces it to a component. Nobody has.

## What Seam assumed that Carbon does not do

1. **Parts are found by `data-seam-part`.** No measured check could run: every one reported `part "root" not found`. The spike changes the scanner so that `root`, when nothing is marked, is the element the scenario's locator found. Any other part still needs the attribute, so nothing inside a component can be measured in code its owner has not marked.
2. **A scenario's route cannot hold a query string.** A story's address is all query: `/iframe.html?id=<story>`. The spike's server answers at `/story/<story>` instead.
3. **The target serves `/seam-build.json`.** A Storybook does not. The spike's server adds it, with the commit of the Carbon checkout.
4. **A locator must match exactly once.** Two of the first ten did not: a story with two checkboxes and one with twelve tags. Both were reported as not checked, as they should be, and each needed a look at the rendered page to fix.
5. **A token binding is `var(--token)` in a stylesheet.** Carbon's source is Sass. Its compiled CSS writes `var(--cds-button-primary, #0f62fe)` with a fallback, routes sizes through component-level variables, and compiles its spacing scale to literal lengths. The binding check, as written, cannot pass on Carbon.
6. **One selector per part.** `.cds--btn` appears in a reset rule and in the component rule, and the fill sits on a modifier class.
7. **One person owns everything.** All 144 contracts name the same login, because the owners file has one.

## After the fixes

[ADR 0062](../adr/0062-scan-unmarked-code.md) dealt with items 1, 2, 3 and part of 5 and 6. The same 540 scenarios were scanned again, this time from a plain file server, at each story's real address, with the build named on the command line.

| Measure | First run | After |
| --- | --- | --- |
| Scenarios checked | 540 of 540 | 540 of 540 |
| Hand-written checks passing | 50 of 58 | 52 of 58 |
| Server written for the spike | Rewrote addresses and served a build file | Serves files and nothing else |
| Parts inside a component | None reachable | Reachable by the contract's selector: the toggle's switch is measured inside the toggle |

The button's fill binding now passes: the variant is a part of its own, and the fallback in `var(--cds-button-primary, #0f62fe)` is accepted. The tile's padding binding still fails, because Carbon routes it through a component-level variable. The link and checkbox measurements are unchanged. The 42 axe findings are unchanged.

## What the screens did with it

Lengths are in screens: how many times the page fills a 900 px tall window.

| Screen | Length at 1360 px | Length at 390 px | Links and buttons |
| --- | --- | --- | --- |
| Overview | 48 | 72 | 66 |
| Findings | 3.5 | 5.8 | 63 |
| Components | 3.7 | 9.3 | 166 |
| Components, Code view | 12 | 17 | 175 |
| History | 7.9 | 22 | 303 |

- **Nothing broke.** No errors and no sideways scrolling at either width.
- **Findings held.** The fold from [ADR 0059](../adr/0059-findings-by-shared-measurement.md) turned 50 findings into five groups and a short remainder. It was built on invented data and works on real data.
- **Overview is a coverage table.** It lists all 540 scenarios, one row each, before anything else. The large-day note predicted this.
- **Components opens on 144 buttons.** They are in file order, with no search and no grouping, and the generated ids are long.
- **History lists one scan among 144 contract files.** The workspace has one commit, so this says little yet.
- **Reviews was empty.** The workspace has no GitHub remote. Nothing about proposals, signatures or delegation was exercised.

## What this does and does not show

It shows that the scanner, bundle, index and screens work on a real library of this size without change to their design, and that a full scan is cheap enough to run on every pull request.

It does not show what a contract costs to write. Ten took about an hour here, most of it finding locators, and they were written by an agent reading compiled CSS, not by the people who own the components. It does not show whether the findings are ones a team would act on. And it exercises one of Seam's two halves: measurement, not shared decisions.

## What it suggests next

- **Decide how a part is found in unmarked code.** A contract already maps a part to a selector for the binding check. Using it for rendered checks too would make inner parts reachable.
- **Decide what a binding means outside plain CSS.** Options are a fallback-tolerant match, reading Sass, or dropping the check where a rendered check covers the same promise.
- **Let a target be a Storybook.** The route rule and the build file are both small, and stories are how most libraries already describe their states.
- **Group and search before anything else on Overview and Components.** The large-day note said so. Real data agrees.
- **Try a product that consumes Carbon.** A library is consistent with itself. Drift, and disagreement about it, shows up where a team uses one.

![Overview with 540 scenarios](carbon-library/overview-1360.png)

![Findings folded by axe rule](carbon-library/findings-1360.png)

![Components with 144 contracts](carbon-library/components-button-1360.png)
