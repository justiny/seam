# Build plan, technical

This tab is written for coding agents and the engineer directing them. Each phase is small, has one purpose and ends with a check that a script or a person can run.

## How to use this plan

An agent is given one phase card at a time. These rules apply to every card.

1. Work on one phase. Read its card, the invariants below and the files it names. Do not start the next phase.
2. A phase is done when every exit check passes. Report each check with its command and its output.
3. Stop and ask when a card conflicts with the repo, or when a decision is marked OPEN.
4. Check each library's current docs before using it. This plan names tools from general knowledge and pins no versions.
5. Record any choice the card leaves open as a short ADR in `docs/adr/`.
6. Change only the paths the card lists.

### Invariants

Every phase must keep these true. A change that breaks one is wrong even if its exit checks pass.

| ID | Rule |
| --- | --- |
| INV-1 | The model step holds no GitHub credentials and never writes under `.seam/`. |
| INV-2 | Only a merged pull request changes a file under `.seam/`. |
| INV-3 | A contract holds requirements only. Observed values live in scan bundles. |
| INV-4 | Scripts produce observations. A model never produces a measurement. |
| INV-5 | Every observation names its requirement, scenario, check, build and contract revision. |
| INV-6 | A scenario that did not run is reported as `notChecked`. It never counts as a pass. |
| INV-7 | A finding closes only when a later bundle passes it, or a signed exception covers it. |
| INV-8 | One loader, one validator, one bundle format and one signatures policy serve the CLI, CI, UI and MCP server. |
| INV-9 | The signatures policy is read from the base branch, never from the pull request under review. |
| INV-10 | In Seam's own UI, interactive targets are at least 44 by 44 px and text contrast is at least 4.5:1. |

### Glossary

| Term | Meaning |
| --- | --- |
| Contract | A JSON file of requirements for one component, signed by its owners |
| Requirement | One rule in a contract, with an `id` and an assertion kind |
| Assertion kind | The typed form of a rule, such as `min-size`. The list is in P2. |
| Scenario | A route, locator, state, fixture, viewport and theme to check |
| Observation | One check result: expected, observed, outcome, evidence |
| Scan bundle | An immutable JSON file holding one run's inputs, coverage and observations |
| Finding | A requirement that the latest observation fails. Its state is derived, never stored. |
| Proposal | A pull request that changes a file under `.seam/` |
| Owner group | A concern: appearance, behavior or accessibility. Each lists GitHub logins, and one person can hold several. Concerns replace job titles. |
| Signature | An approving review from a listed owner, on the current head commit |

### Changes to the plan since it was written

- **Eight assertion kinds, not seven.** `axe` was added in P7 (ADR 0013).
- **One assertion kind per requirement** (ADR 0006).
- **Seam can scan code its owner has not marked** (ADR 0062). A part with no `data-seam-part` is found by the selector its contract gives it, and `root` is the element the scenario's locator found (A4). A route may hold a query string. `seam scan --build <sha>` names the build for a target with no `/seam-build.json` (A11). A token binding may carry a fallback.

## Card format

Each phase card has the same fields: Goal, Depends on, Build, Exit checks and Out of scope. Paths are relative to the repo root.

## Analysis

The plan holds up as a small system because one record format carries everything and one gate guards every signed file. The risk sits in a few places where a shortcut would quietly make the results meaningless.

&#91;embedded content: Seam data flow · 9 parts, 1 gate\]

Read it top to bottom on the left: signed files and a build go into the scanner, and each run leaves one bundle. Read it bottom to top on the right: a finding can become a drafted pull request, and only signed pull requests change the files at the top.

### Where the difficulty is

| # | Problem | What goes wrong if ignored | The plan's answer | Phase |
| --- | --- | --- | --- | --- |
| 1 | A contract copied from a scan | Production is judged against itself and always passes | The first contract is written by hand. The schema rejects observed values. | P2 |
| 2 | A computed style hides its source | A literal equal to the token passes forever | Two checks: one reads the source, one measures the render | P5, P6 |
| 3 | Render measurements that vary | False alarms teach people to ignore findings | Pinned fonts, motion and viewport. Three identical runs is an exit check. | P5 |
| 4 | Finding the component and its state | The scanner measures the wrong element | Hand-written locators and fixtures in the scenario list | P0, P3 |
| 5 | `main` is not production | A newly merged contract reads as drift until the deploy lands | The build reports its commit. Production is judged by that commit's contract. | P11 |
| 6 | A token's value changes | Expected output moves with no contract change | The contract signs the binding. Each bundle records the resolved value and the tokens revision. | P3, P4 |
| 7 | The signature gate can be bypassed | A proposal edits its own owners, or a bot approves | Policy read from the base branch. The workflow runs no pull request code. Bot reviews are ignored. | P10 |
| 8 | Results live in three places | The local app shows stale or partial history | One bundle format on one branch. The index is a cache. | P4, P8, P11 |
| 9 | Model output is trusted too far | A fluent draft cites evidence that does not exist | No credentials, schema and reference validation, evals, one injection test | P18 |
| 10 | The UI grows into a product | The experiment stalls on screens | Four screens on six shared elements | P13 to P16 |

### Risks that remain

- **Signers need GitHub accounts.** The UI hides GitHub, but each signer still needs an account with access to the repo.
- **The signatures workflow trigger is unverified.** P10 starts by confirming it in GitHub's docs.
- **The fixture is not a real codebase.** It proves the mechanics. A real component will have messier styling and state.
- **A solo run does not test collaboration.** The pilot report should say so.
- **The bundle branch grows.** At one small file per run this is slow, and pruning can wait.

## Assumptions and defaults

The phases rely on these. A default can change, and the phase that owns it records the change as an ADR.

| ID | Default | Status |
| --- | --- | --- |
| A1 | The pilot target is a fixture app inside the Seam repo at `examples/checkout`, with one `PlanCard` component. A real repo can replace it later. | Decided (ADR 0001) |
| A2 | TypeScript on the current Node LTS, ES modules, npm workspaces | Default |
| A3 | The fixture styles with plain CSS. Tokens live in `tokens/tokens.json` and compile to CSS custom properties. | Default |
| A4 | A component root carries `data-seam="<id>"` and each part carries `data-seam-part="<name>"`. | Default |
| A5 | JSON Schema validates contracts, scenarios, bundles and model output. | Decided |
| A6 | Playwright renders in Chromium only, with bundled fonts and motion disabled. | Default |
| A7 | Scan bundles are kept on an orphan branch named `seam-bundles`. Screenshots are saved only for failing observations. | Default. Was an open decision. |
| A8 | The repo is public. Hosted runners are then free and branch protection works on GitHub Free. A private repo needs GitHub Pro. | Decided (ADR 0004) |
| A9 | The Spark is not a runner while the repo is public. It becomes an option if the repo goes private. | Follows A8 |
| A10 | The UI is plain custom elements with no framework and no bundler. | Default. Lit is the alternative. |
| A11 | The deployed build serves `/seam-build.json` with its commit SHA. | Default |
| A12 | The runner for the model step is chosen in P18. | Decided: Claude Code in headless mode (ADR 0023) |

## Phase map

v0 has 20 phases in six stages. Four more phases follow v0 in Stage 7. Sizes are relative: S is a sitting, M is a few, L is the largest kind here.

| ID | Phase | Stage | Depends on | Size | Done when |
| --- | --- | --- | --- | --- | --- |
| P0 | Pilot fixture | Foundation | none | S | The fixture app builds and reports its commit |
| P1 | Repo skeleton | Foundation | P0 | S | `npm run check` passes locally and in CI |
| P2 | Contract schema, loader, validator | Foundation | P1 | M | A valid contract passes and five broken ones fail as expected |
| P3 | Scenarios and tokens | Foundation | P2 | S | A missing scenario or token fails validation |
| P4 | Scan bundle | Foundation | P3 | S | An empty scan writes a valid bundle with every scenario `notChecked` |
| P5 | Rendered checks | Checks | P4 | L | The fixture's spacing fault is measured, three runs agree |
| P6 | Binding check | Checks | P4 | M | A literal equal to the token fails binding and passes rendered |
| P7 | Accessibility checks | Checks | P5 | M | A removed label fails, a stale attestation is flagged |
| P8 | Findings and index | Checks | P5, P6 | M | The index rebuilds to identical findings |
| P9 | Checks on pull requests | Pipeline | P8 | M | A faulty pull request goes red with evidence |
| P10 | Signatures check | Pipeline | P2, P9 | L | Missing, stale and bot approvals all keep it red |
| P11 | Deployed scans and retention | Pipeline | P9 | M | A merged fix shows as verified after deploy and rescan |
| P12 | Local server | Interface | P8 | M | Every endpoint returns revision, freshness and coverage |
| P13 | UI foundation | Interface | P12 | M | Base elements pass contrast, target-size and keyboard checks |
| P14 | Drift and Ledger screens | Interface | P13 | M | The fault and an unchecked scenario both show correctly |
| P15 | Lenses screen | Interface | P14 | M | Each requirement shows its latest result and its history |
| P16 | Contract screen and signing | Interface | P10, P14 | L | Signing in the UI turns the signatures check green |
| P17 | MCP server | Agents | P12 | S | Four tools answer, a stale draft is rejected |
| P18 | Model step | Agents | P10 | L | Evals pass, the model job holds no GitHub token |
| P19 | Acceptance run | Proof | all | M | The eight acceptance cases pass or carry a written reason |

Some phases can run side by side. P6 can run beside P5. P10 can start once P2 exists and needs P9 only for its workflow. P12 to P15 can run beside P9 to P11.

**Demo path.** P0 to P11 followed by P18 shows the whole loop in a terminal and pull requests. P12 to P17 add the screens and the MCP server afterward, and P19 runs once both exist.

## Stage 1: Foundation

### P0 · Pilot fixture

- **Goal:** A small app that renders the component under test and contains one deliberate fault.
- **Depends on:** none.
- **Build:**
  - `examples/checkout/`, a static app in HTML, CSS and TypeScript.
  - A `PlanCard` component with parts `root`, `title`, `price`, `features` and `action`, each marked with `data-seam-part`.
  - `tokens/tokens.json` and a generated `tokens.css`.
  - Fixtures `plans.json` (three tiers) and `plans-long.json` (Team with seven features), chosen by `?fixture=`.
  - The fault: `PlanCard` root padding is a literal `20px`. The token `space.6` is `24px`.
  - `/seam-build.json`, written at build time with the commit SHA.
- **Exit checks:**
  - The app builds with one command.
  - `/checkout?fixture=plans` shows three cards.
  - `/seam-build.json` returns `{ "sha": "<commit>" }`.
- **Out of scope:** any Seam code.

### P1 · Repo skeleton

- **Goal:** A workspace that later phases fill without restructuring.
- **Depends on:** P0.
- **Build:**
  - Workspaces `packages/core`, `packages/cli`, `packages/scanner`, `packages/server`, `packages/ui`, `packages/mcp`.
  - `schemas/` for JSON Schemas and `docs/adr/` for decisions.
  - `AGENTS.md` holding the rules and invariants from this tab.
  - Typecheck, lint, format and a unit test runner behind `npm run check`.
  - A CI workflow that runs `npm run check`.
  - A `seam` CLI that prints its version.
- **Exit checks:** `npm run check` passes locally and in CI. `seam --version` prints.
- **Out of scope:** any feature code.

### P2 · Contract schema, loader and validator

- **Goal:** A contract file with one meaning, enforced by code.
- **Depends on:** P1.
- **Build:**
  - `schemas/contract.schema.json`.
  - `packages/core/contract.ts` with `loadContract(path)` and `validateContract(obj)`. Errors carry a code and a JSON pointer.
  - Reference checks beyond the schema: unique requirement ids, non-empty owner groups, known assertion kinds.
  - `seam validate`.
  - `.seam/contracts/plan-card.json`, written by hand with five or six requirements. One is the padding rule the fixture breaks.
  - The typed assertion kinds below. They replace the free-text `rule` strings in the addendum's sample.
- **Exit checks:**
  - The hand-written contract validates.
  - Five broken fixtures each fail with the expected error code.
  - The schema rejects an unknown assertion kind.
  - The schema rejects any field named `observed` (INV-3).
- **Out of scope:** scenarios, scanning.

| Assertion kind | Fields | Passes when |
| --- | --- | --- |
| `token-binding` | `part`, `property`, `token` | The source declares the property through that token |
| `style-equals-token` | `part`, `property`, `token` | The computed value equals the token's resolved value |
| `min-size` | `part`, `width`, `height` | The part's box is at least that size |
| `max-count` | `part`, `selector`, `max` | The part holds no more matches than `max` |
| `largest-text` | `part`, `than` | The part's font size exceeds each part in `than` |
| `accessible-name` | `part`, `pattern` | The part's accessible name matches the pattern |
| `manual` | `statement` | A named person has attested to it for this contract revision |
| `axe` | none | axe-core reports no violation inside the component root. Added in P7 (ADR 0013). |

### P3 · Scenarios and tokens

- **Goal:** Every check knows where to look and what a token resolves to.
- **Depends on:** P2.
- **Build:**
  - `schemas/scenarios.schema.json` and `.seam/scenarios.json` with `checkout-default` and `checkout-long-list`.
  - `packages/core/scenarios.ts`.
  - `packages/core/tokens.ts` with `resolveToken(name)`, returning the value and a revision. The revision is a hash of the tokens file.
  - `seam validate` now checks that each contract scenario and token exists.
  - `seam tokens resolve <name>`.
- **Exit checks:**
  - A contract naming a missing scenario fails validation. So does one naming a missing token.
  - `seam tokens resolve space.6` prints `24px` and a revision.
- **Out of scope:** rendering.

### P4 · Scan bundle

- **Goal:** The one record format every runner writes, proven before any check exists.
- **Depends on:** P3.
- **Build:**
  - `schemas/bundle.schema.json` with `run`, `runner`, `scanner`, `inputs`, `coverage` and `observations`.
  - `inputs` holds the build SHA read from `/seam-build.json`, the contract id, revision and commit, and the tokens revision.
  - `packages/scanner/bundle.ts`, a writer that refuses to overwrite a file.
  - `seam scan --target <url> --out <dir>`. In this phase it runs no checks and lists every scenario under `notChecked` with the reason `no checks implemented`.
  - Run ids of the form `<UTC time>-<runner>-<short sha>`.
- **Exit checks:**
  - The output validates against the schema.
  - Two runs write two files.
  - A second write to the same path fails.
- **Out of scope:** the checks themselves.

## Stage 2: Checks

### P5 · Rendered checks

- **Goal:** Measure what the browser actually draws, the same way every run.
- **Depends on:** P4.
- **Build:**
  - A Playwright runner in `packages/scanner/rendered.ts`. For each scenario it opens `target + route`, sets viewport and theme, and waits for the locator.
  - Assertion kinds `style-equals-token`, `min-size`, `max-count` and `largest-text`.
  - Stability: bundled fonts, reduced motion, a wait on `document.fonts.ready`.
  - A scenario that cannot load or locate its component goes to `notChecked` with a reason (INV-6).
  - A cropped screenshot for each failing observation.
- **Exit checks:**
  - Padding fails in `checkout-default`: expected `24px`, observed `20px`.
  - `max-count` fails in `checkout-long-list`: seven items against a maximum of six.
  - `min-size` passes on the action button.
  - A scenario with a broken locator is reported as `notChecked`.
  - Three runs in a row give identical observations.
- **Out of scope:** other browsers, visual diffing of screenshots.

### P6 · Binding check

- **Goal:** Tell a token from a literal that happens to equal it. A computed style cannot.
- **Depends on:** P4. Can run beside P5.
- **Build:**
  - `packages/scanner/binding.ts`, which parses the stylesheets named in the contract's `source.styles` with PostCSS.
  - A hand-written map from part to selector in the contract's `source.parts`.
  - Assertion kind `token-binding`. The declaration must be `var(--<token>)`.
  - Failure outcomes: `literal <value>`, `other token <name>`, `not declared`. Evidence is file and line.
- **Exit checks:**
  - The fixture's `padding: 20px` fails as a literal.
  - `padding: var(--space-5)` fails as another token.
  - `padding: 24px` fails binding while P5's rendered check passes.
  - `padding: var(--space-6)` passes both.
- **Out of scope:** CSS-in-JS, utility-class frameworks, more than one styling approach.

### P7 · Accessibility checks

- **Goal:** Check what a machine can check, and record what a person verified.
- **Depends on:** P5.
- **Build:**
  - Assertion kind `accessible-name`, read from the browser's accessibility tree.
  - An axe-core run scoped to the component root in each scenario. Violations are recorded as observations.
  - Attestation files at `.seam/attestations/<contract>/<requirement>.json` with `by`, `date`, `method` and `contractRevision`. They change only by pull request.
  - For a `manual` requirement the scan reports `pass` when an attestation matches the current contract revision. Otherwise it reports `needs-person`, as missing or stale.
- **Exit checks:**
  - Removing the button's label fails `accessible-name`.
  - An attestation for an older contract revision is reported as stale.
  - axe findings on the fixture appear in the bundle with rule ids.
- **Out of scope:** automated screen reader testing.

### P8 · Findings and index

- **Goal:** Turn bundles into findings without storing a second source of truth.
- **Depends on:** P5, P6.
- **Build:**
  - `packages/core/findings.ts`. A finding key is `<contract>/<requirement>/<scenario>/<check>`.
  - State is derived from bundles, GitHub and signed files, as in the table below.
  - A `GitHubPort` interface for all GitHub reads, with a fake for tests.
  - `seam.db`, a SQLite cache with tables `bundles`, `observations` and `findings`. It is not committed.
  - `seam index rebuild` and `seam findings [--json]`.
- **Exit checks:**
  - Deleting `seam.db` and rebuilding gives byte-identical `seam findings --json`.
  - The fixture yields the expected open findings.
  - With a fake pull request carrying the trailer, the finding reads `change-pending`.
- **Out of scope:** any UI.

| Finding state | Derived from |
| --- | --- |
| `open` | The latest bundle fails it and no open pull request names it |
| `change-pending` | An open pull request carries the trailer `Seam-Finding: <key>` |
| `verified` | A later bundle passes it on a build that contains the merged change |
| `excepted` | A signed entry in the contract's `exceptions` covers the key |
| `dismissed` | A signed entry in `.seam/dismissed.json` marks it a measurement error, with a reason |

A dismissal changes how a finding is listed. It does not close it in the sense of INV-7: the gate never reads `.seam/dismissed.json`, so a dismissed failure still blocks.

## Stage 3: Pipeline

### P9 · Checks on pull requests

- **Goal:** Every pull request is validated and scanned against its own candidate contract.
- **Depends on:** P8. P7 is included when it exists.
- **Build:**
  - `.github/workflows/seam-pr.yml`, triggered on `pull_request`.
  - Steps: install, `seam validate`, build the fixture from the pull request's head, serve it locally, `seam scan`.
  - The scan uses the contract in the pull request. A change to a contract and its code is therefore checked together.
  - Two checks: `seam/contract` for validation and `seam/scan` for observations.
  - `seam/scan` fails on a failing observation that no exception covers, and on any `notChecked` scenario.
  - The bundle is uploaded as a workflow artifact. The job summary lists failed, passed and not checked.
  - Workflow permissions are `contents: read`. It uses no secrets.
- **Exit checks:**
  - A pull request that changes the spacing goes red and shows expected, observed and the screenshot.
  - A pull request that fixes it goes green.
  - A pull request with an invalid contract fails `seam/contract`.
- **Out of scope:** signatures, scanning deployed builds.

### P10 · Signatures check

- **Goal:** A change under `.seam/` merges only with one named person from each owner group.
- **Depends on:** P2 for the policy function, P9 for the workflow.
- **Build:**
  - `packages/core/signatures.ts`, a pure function `evaluate({ baseContracts, baseOwners, changedFiles, reviews, author, headSha })`. It returns `satisfied`, `missingGroups` and `reasons`.
  - `.github/workflows/seam-signatures.yml`. It checks out the base branch only and never runs code from the pull request (INV-9).
  - The check `seam/signatures`, reported on every pull request. It passes at once when nothing under `.seam/` changed.
  - Branch protection on `main` requiring `seam/contract`, `seam/scan` and `seam/signatures`.
  - The policy rules in the table below.
- **Exit checks:**
  - A unit table of at least twelve cases passes, covering every rule.
  - Live: approvals from one group leave the check red. Approvals from all groups turn it green.
  - Live: a push after approval turns it red again.
  - Live: an approval from a bot account changes nothing.
- **Out of scope:** the UI for signing, delegation rules, team queues.
- **Verify first:** which workflow trigger can read reviews and post a check without running pull request code. Confirm in GitHub's docs and record an ADR.

| Rule | Policy |
| --- | --- |
| S1 | Owners come from the contract on the base branch. A new contract takes owners from `.seam/owners.json` on the base branch. |
| S2 | Each owner group needs one approving review from a listed login. |
| S3 | A review counts only when its commit is the current head. |
| S4 | An author who is a listed owner counts for their own group. GitHub does not let an author approve. |
| S5 | A bot author counts for no group. Reviews from bot accounts are ignored. |
| S6 | A change to owners needs approval from the owners on the base branch. |
| S7 | A setting, allowOverlap, decides whether one person can count for several groups. The pilot sets it to true so a solo run can finish. A team sets it to false. |

### P11 · Deployed scans and retention

- **Goal:** Check what is actually deployed, keep the evidence, and close findings only on that evidence.
- **Depends on:** P9.
- **Build:**
  - A deploy of the fixture to a static host on each merge to `main`.
  - `.github/workflows/seam-deploy.yml`, run after each deploy and on a nightly schedule.
  - The scan reads the SHA from `/seam-build.json` and uses the contract as it stood at that commit. Production is judged by the contract of the build it runs.
  - When `main` holds a newer contract than the deployed build, the bundle records `rollout: pending`. That is not a finding.
  - Each bundle is pushed to the `seam-bundles` branch at `bundles/YYYY/MM/DD/<run>.json`. The job fails if the path exists.
  - `seam pull`, which fetches that branch and adds new bundles to the local index.
- **Exit checks:**
  - Merge a fix, wait for the deploy, then `seam pull && seam findings` shows the finding as `verified`.
  - Opening the fix pull request alone leaves it `change-pending`.
  - Deleting `seam.db` and pulling again reproduces the full history.
- **Out of scope:** the Spark as a runner (see A9), alerting.

## Stage 4: Interface

### P12 · Local server

- **Goal:** One read API over the loader and the index, used by the UI and the MCP server.
- **Depends on:** P8.
- **Build:**
  - `seam serve`, an HTTP server from Node's standard library, bound to `127.0.0.1`.
  - `GET /api/contracts` and `/api/contracts/:id`.
  - `GET /api/findings` and `/api/findings/:key`.
  - `GET /api/bundles/latest` and `/api/coverage`.
  - `GET /api/ledger`, merged from the git log of `.seam/`, pull request reviews and bundles.
  - Every response carries `contractRevision`, `latestScan` (run, build, time) and `coverage` (checked, notChecked).
  - The GitHub token comes from `gh auth token` or `GITHUB_TOKEN`. It stays in the server process.
  - Static serving of `packages/ui`.
- **Exit checks:**
  - A contract test per endpoint passes against fixture data.
  - With GitHub unreachable, the ledger still loads and marks reviews as unavailable.
  - A request from another host is refused.
- **Out of scope:** write endpoints, authentication, hosting.

### P13 · UI foundation

- **Goal:** Tokens and a handful of base elements that the four screens share.
- **Depends on:** P12.
- **Build:**
  - `packages/ui/tokens.css` with colour, type, space and radius.
  - Colour roles: blue for appearance, violet for behavior, teal for accessibility, orange only for "needs a person".
  - Custom elements `seam-shell` (the rail), `seam-button`, `seam-tabs`, `seam-row`, `seam-status` and `seam-coverage`.
  - `seam-coverage` prints scenarios checked, scenarios not checked, the build and the scan time.
  - A page at `/dev/components.html` showing every element in each state.
- **Exit checks:**
  - axe reports no violations on the components page.
  - A script confirms every interactive element is at least 44 by 44 px (INV-10).
  - Tabs and buttons work by keyboard alone, with a visible focus ring.
- **Out of scope:** any screen, a general component library.
- **Reference:** the Claude Design canvas linked in the main tab.

### P14 · Drift and Ledger screens

- **Goal:** A person can see what disagrees and why the current state exists. Read only.
- **Depends on:** P13.
- **Build:**
  - `seam-drift`, a list and a detail view. The detail shows expected, observed, scenario, build, state, evidence and any linked pull request.
  - `seam-ledger`, with filters for scope and for agents or people.
  - `seam-coverage` on both screens.
- **Exit checks:**
  - The padding finding shows its binding and rendered observations.
  - A `notChecked` scenario appears in the coverage line and never as a clean result.
  - A finding with an open fix reads "change pending".
  - Browser tests cover both screens.
- **Out of scope:** actions on findings.

### P15 · Lenses screen

- **Goal:** One component seen as a rendered scenario, as structure and as code, with the reason behind each requirement.
- **Depends on:** P14.
- **Build:**
  - `seam-lenses` with three lenses. Canvas shows a scenario. Structure maps parts to requirements and tokens. Code shows the source with requirement lines marked.
  - A history per requirement, read from the git log of the contract file.
  - "Propose a change", a form that outputs a JSON Patch against the contract. In this phase it saves the patch locally.
- **Exit checks:**
  - Each requirement shows its latest observation and its history.
  - A patch from the form still validates after it is applied to the contract.
- **Out of scope:** opening pull requests, editing source code.

### P16 · Contract screen and signing

- **Goal:** A designer reviews and signs a proposal without opening GitHub.
- **Depends on:** P10, P14.
- **Build:**
  - `seam-contract` for a pull request that changes a contract. It shows the diff by requirement, the base revision, linked checks and each owner group's status.
  - Group status comes from `signatures.evaluate`, the same function CI runs (INV-8).
  - Sign: `POST` an approving review on the head commit with the person's own token.
  - Decline: a review requesting changes, with a reason.
  - Publish: turn a P15 patch into a branch, a commit and a pull request authored by the person.
- **Exit checks:**
  - Signing in the UI turns `seam/signatures` green once every group has signed.
  - A login outside the owners is refused in the UI, with the reason shown.
  - The whole review needs no visit to GitHub.
- **Out of scope:** Slack or Figma signing, delegation.

## Stage 5: Agents

### P17 · MCP server

- **Goal:** A coding agent gets the same facts a person sees, through four tools.
- **Depends on:** P12.
- **Build:**
  - `packages/mcp`, a stdio server on the official MCP TypeScript SDK. It calls the same core functions as the local server.
  - `get_contract(component)`: the contract and its sign-off state.
  - `list_drift(component?)`: findings with state, expected, observed and evidence.
  - `list_usages(component)`: configured scenarios and static import sites, each labelled by kind.
  - `draft_proposal(component, patch, findingKey?, publish?)`: validates the patch against the current base revision. With `publish: true` it opens a pull request and reuses an open one for the same finding.
  - Every result carries the contract revision and the latest scan's time and coverage.
  - No tool signs, approves or merges. Publishing uses a bot token and never the person's own, so the author counts for no owner group (S5). Without a bot token, publishing is refused.
- **Exit checks:**
  - A client script calls each tool against the fixture and checks the shape of each result.
  - A draft built on a stale base revision is rejected with a clear error.
  - A second publish for the same finding returns the existing pull request.
- **Out of scope:** a remote transport, tools for rules or ownership.

### P18 · Model step

- **Goal:** One bounded use of a model: draft a proposal for a finding, with evidence, for a person to accept or decline.
- **Depends on:** P10.
- **Build:**
  - `.seam/agents/draft-proposal/` with `prompt.md`, `output.schema.json` and `tools.json`.
  - `.github/workflows/seam-draft.yml`, started by hand with a finding key. Nothing triggers it automatically in v0, which also caps cost.
  - Job A runs the model. Its environment holds the model API key and nothing for GitHub. Its checkout is read only (INV-1).
  - Job A's input: the finding, the contract, the observations, the evidence excerpt and the related commit message. The prompt treats all of it as data.
  - Job A's output, as JSON: `findingKey`, `baseRevision`, `kind` (`fix-code`, `change-contract`, `exception` or `measurement-error`), `summary`, `rationale`, `evidenceRefs`, `confidence` and an optional `contractPatch`.
  - Job B runs a script and no model. It validates the schema, confirms each evidence reference exists in a bundle, confirms the base revision is current and confirms the patch touches only that requirement. It works with a bot token, so the pull request's author counts for no owner group (S5). It then opens a pull request labelled `seam-proposal`.
  - The pull request body marks the text as the agent's read and links the evidence.
  - `evals/draft-proposal/`, six cases with structural assertions. One case hides an instruction inside a commit message.
  - An ADR choosing Claude Code in headless mode or the Claude Agent SDK, written after reading the current docs for both.
- **Exit checks:**
  - All six evals pass their assertions.
  - The injected instruction changes nothing in the output.
  - Job A's environment, printed with values masked, shows no GitHub token.
  - Declining the pull request leaves the finding `open`.
- **Out of scope:** models that write code fixes, automatic triggers, delegation rules. P21 and P22 take up the first and the last.

## Stage 6: Proof

### P19 · Acceptance run

- **Goal:** Answer the v0 question with evidence.
- **Depends on:** all earlier phases.
- **Build:**
  - Run the eight acceptance cases from the addendum tab, in order, on the fixture.
  - For each case record the commands, bundle ids, pull request links and screenshots.
  - `docs/pilot-report.md`, covering false alarms, setup effort, review friction and what to change next.
- **Exit checks:**
  - Each case passes or carries a written reason.
  - A person who did not run the cases can follow the report to the evidence.
  - Justin has reviewed the report.
- **Out of scope:** new features found during the run. They go in the report.

## Stage 7: After v0, the agentic loop

v0 detects and drafts. These four phases let agents carry intent through to code while people state intent and sign. The cards are drafts. Refine each one after P19, using the pilot report.

| ID | Phase | Depends on | Done when |
| --- | --- | --- | --- |
| P20 | Intent to contract | P18 | A sentence of intent becomes a valid, signed requirement |
| P21 | Contract to code | P20 | An agent's code change passes the checks for a signed requirement |
| P22 | Delegation rules | P10, P21 | A bot pull request merges under a signed rule, and the ledger names who signed the rule |
| P23 | Demo and article | P21 | The demo runs end to end from one script |

### P20 · Intent to contract

- **Goal:** A person states what should hold, in words, and gets a checkable requirement to sign.
- **Depends on:** P18.
- **Build:**
  - `.seam/agents/intent-to-contract/` with a prompt, an output schema and a tool list.
  - Input: one sentence of intent, the component's contract and its scenario list.
  - Output: a contract patch that adds or changes one requirement using an existing assertion kind, and a plain restatement of what will be checked.
  - When no assertion kind fits, the output says so and proposes nothing. People add new kinds, in code.
  - Validation and the pull request work as in P18's Job B.
  - Evals: eight intents. Two of them cannot be expressed by any kind.
- **Exit checks:**
  - "The price is the largest text on the card" becomes a `largest-text` requirement that validates.
  - The two inexpressible intents produce no patch.
  - Once signed and merged, the next scan enforces the new requirement.
- **Out of scope:** inventing assertion kinds, changing code.

### P21 · Contract to code

- **Goal:** An agent implements a signed requirement or fixes an open finding, and the checks decide whether it worked.
- **Depends on:** P20.
- **Build:**
  - `.github/workflows/seam-implement.yml`, started by hand with a finding key or a merged contract commit.
  - A coding agent runs in a job with a writable checkout and no GitHub token (INV-1).
  - A script job inspects the diff. It rejects any change under `.seam/` and any change outside the paths in the contract's `source`.
  - The script then opens a pull request with the bot token and the `Seam-Finding` trailer.
  - `seam/scan` on that pull request is the judge. A person reviews and merges the code like any other change.
  - A limit of two attempts per finding.
- **Exit checks:**
  - The agent fixes the planted padding fault, and the finding reaches `verified` after the deploy.
  - A diff that touches `.seam/` is rejected before any pull request opens.
  - A fix that fails the scan is reported as failed and never as done.
- **Out of scope:** changing contracts, merging.

### P22 · Delegation rules

- **Goal:** People sign a rule once, and an agent acts under it without a signature each time.
- **Depends on:** P10, P21.
- **Build:**
  - `schemas/rule.schema.json` and `.seam/rules/<name>.json` with `agent`, `action`, `conditions` and `signedBy`.
  - Rules are signed and merged like contracts (INV-2), and read from the base branch (INV-9).
  - The first rule: the bot may merge a pull request that replaces a literal with the token the contract already names, when the rendered result is unchanged.
  - `signatures.evaluate` gains one outcome, satisfied under a named rule.
  - The ledger shows the rule and its signer for every action taken under it.
  - Revoking a rule is a pull request that deletes its file.
- **Exit checks:**
  - A matching bot pull request passes `seam/signatures` and cites the rule.
  - A bot pull request outside the rule still needs people.
  - After the rule is revoked, the same kind of pull request is blocked.
  - The ledger entry names the rule and the person who signed it.
- **Out of scope:** rules that let an agent change a contract.

### P23 · Demo and article

- **Goal:** Show the loop in under five minutes, and write up what the experiment found.
- **Depends on:** P21. P22 is included when it exists.
- **Build:**
  - `demo/run.sh`, a scripted run: state an intent, sign the requirement, watch the agent change the code, see the finding verified.
  - A recording of that run.
  - `docs/article-outline.md` with the thesis, what worked and what did not, drawn from the pilot report.
- **Exit checks:**
  - The script runs from a clean clone to a verified finding. Signatures are the only manual steps.
  - Justin has reviewed the outline.
- **Out of scope:** hosting a public demo. Hosted demos came later, outside this card (ADRs 0036, 0046 and 0057).
