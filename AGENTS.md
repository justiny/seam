# Seam: agent instructions

Seam is a personal experiment. It is a thin layer that keeps design and code in agreement: a signed contract for each component, scripts that check the real product against it, an immutable record of every scan, and named people signing any contract change. Scripts measure, a model drafts, people decide.

Read [the project vision](VISION.md) when proposing future work. It explains the focus on shared decisions, human accountability, and how to evaluate whether Seam helps a team. The build plan governs implementation.

Before proposing or changing Seam’s UI, read the [experience principles](docs/design/experience-principles.md), [product experience](docs/design/product-experience.md) and [implementation roadmap](docs/design/implementation-roadmap.md). Use them to explain whose decision the change helps and how to test it. Layouts are examples. The roadmap does not authorize additional phases or change the build plan, signing policy or research protocol.

The plan lives in `docs/plan/`:

- `docs/plan/technical-approach.md` — architecture and reasons
- `docs/plan/v0-addendum.md` — definitions, sample files, acceptance cases
- `docs/plan/build-plan.md` — rules, invariants, phase cards P0 to P23
- `docs/plan/build-plan-plain.md` — the same plan in plain language

Where the files disagree, `docs/plan/build-plan.md` wins. Two known differences: contract rules use the seven typed assertion kinds from phase P2, not the free-text `rule` strings in the addendum sample, and findings have five derived states, not four.

The sections below from "Working rules" to "Assumptions and defaults" are copied from `docs/plan/build-plan.md`. If they drift from that file, that file wins; fix this one.

## How we work

- One phase per session. Do not start the next phase.
- Report every exit check with its command and its output.
- Record any choice a card leaves open as a short ADR in `docs/adr/`.

## Working rules

An agent is given one phase card at a time. These rules apply to every card.

1. Work on one phase. Read its card, the invariants below and the files it names. Do not start the next phase.
2. A phase is done when every exit check passes. Report each check with its command and its output.
3. Stop and ask when a card conflicts with the repo, or when a decision is marked OPEN.
4. Check each library's current docs before using it. This plan names tools from general knowledge and pins no versions.
5. Record any choice the card leaves open as a short ADR in `docs/adr/`.
6. Change only the paths the card lists.

## Invariants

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

## Glossary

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

## Card format

Each phase card has the same fields: Goal, Depends on, Build, Exit checks and Out of scope. Paths are relative to the repo root.

## Changes to the plan since it was written

- **Eight assertion kinds, not seven.** `axe` was added in P7 (ADR 0013).
- **One assertion kind per requirement** (ADR 0006).

## Assumptions and defaults

The phases rely on these. A default can change, and the phase that owns it records the change as an ADR.

| ID | Default | Status |
| --- | --- | --- |
| A1 | The pilot target is a fixture app inside the Seam repo at `examples/checkout`, with one `PlanCard` component. A real repo can replace it later. | Default. The pilot choice is OPEN. |
| A2 | TypeScript on the current Node LTS, ES modules, npm workspaces | Default |
| A3 | The fixture styles with plain CSS. Tokens live in `tokens/tokens.json` and compile to CSS custom properties. | Default |
| A4 | A component root carries `data-seam="<id>"` and each part carries `data-seam-part="<name>"`. | Default |
| A5 | JSON Schema validates contracts, scenarios, bundles and model output. | Decided |
| A6 | Playwright renders in Chromium only, with bundled fonts and motion disabled. | Default |
| A7 | Scan bundles are kept on an orphan branch named `seam-bundles`. Screenshots are saved only for failing observations. | Default. Was an open decision. |
| A8 | The repo is public. Hosted runners are then free and branch protection works on GitHub Free. A private repo needs GitHub Pro. | Default. OPEN in the main doc. |
| A9 | The Spark is not a runner while the repo is public. It becomes an option if the repo goes private. | Follows A8 |
| A10 | The UI is plain custom elements with no framework and no bundler. | Default. Lit is the alternative. |
| A11 | The deployed build serves `/seam-build.json` with its commit SHA. | Default |
| A12 | The runner for the model step is chosen in P18. | OPEN |

## Repo layout and commands

Added in P1. Node is pinned to the major in `.node-version`. Install once with `npm ci` at the repo root.

| Path | What it holds |
| --- | --- |
| `packages/core` | Loader, validator, scenarios, tokens, findings, signatures policy |
| `packages/cli` | The `seam` command |
| `packages/scanner` | Bundle writer and the checks |
| `packages/server` | Local read API |
| `packages/ui` | Seam's own screens |
| `packages/mcp` | MCP server |
| `examples/checkout` | The pilot fixture app. Its padding fault was planted in P0 and fixed by the pull request P11 merges. The seven-feature long list is covered by a signed exception. |
| `tokens/tokens.json` | The fixture's design tokens |
| `schemas/` | JSON Schemas |
| `.seam/contracts/` | Signed contracts. Change them only by pull request (INV-2). |
| `.seam/scenarios.json` | The scenario list. The same rule applies. |
| `.seam/owners.json` | Who signs signed files that no contract owns, and whether one person may count for several groups. It also lists machine accounts under `agents`. The same rule applies. |
| `.seam/rules/` | Delegation rules: what a machine account may do without a signature each time. Signed by the people each file names. Deleting a file revokes it. The same rule applies. |
| `.seam/attestations/` | A person's record of a hand test, per manual requirement. The same rule applies. Never write one on a person's behalf. |
| `.seam/agents/draft-proposal/` | The model step's prompt, output schema and tool allowlist. The same rule applies. |
| `.seam/agents/intent-to-contract/` | The intent step's prompt, output schema and tool allowlist. The same rule applies. |
| `evals/intent-to-contract/` | Eight sentences for the intent step, and the pinned contract they run against. |
| `.seam/agents/implement/` | The coding agent's prompt, output schema and tool allowlist. The same rule applies. |
| `evals/draft-proposal/` | Six cases for the model step, run with `npx seam draft eval`. |
| `docs/adr/` | Decision records, numbered in order |

| Command | What it does |
| --- | --- |
| `npm run check` | Typecheck, lint, format check and unit tests. CI runs the same command. |
| `npm run format` | Apply formatting and safe lint fixes |
| `npm test` | Unit tests only |
| `npx seam --version` | Run the CLI |
| `npx seam validate` | Validate the scenario list and every contract, and check that each scenario and token a contract names exists |
| `npx seam scan --target <url> --out <dir>` | Open each scenario in Chromium, run the rendered checks, read the stylesheets for the binding check and write one bundle. Screenshots of failures go in `<dir>/<run>/`. A bundle is never overwritten. |
| `npx playwright install --only-shell chromium` | One-time browser download the scanner and its tests need |
| `npx seam index rebuild` | Rebuild `seam.db` from the bundle files in `seam-bundles/`. Both are ignored by git. |
| `npx seam findings [--json]` | List findings and their derived state. `--offline` skips GitHub. |
| `npx seam gate <bundle or dir> [--summary <file>] [--ahead-of <ref>]` | Decide whether a scan blocks. Exits 1 on a failure no exception covers, or on a scenario not checked. With `--ahead-of <ref>`, a change that touches only `.seam/` does not block on a requirement it changed: the contract is ahead of the code. |
| `npx seam signatures [--pr <n>] [--post]` | Decide whether a pull request has every signature its `.seam/` changes need, and whether a machine account's code change has an owner's approval or a signed rule. Owners and rules are read from the checkout. `--post` sets the `seam/signatures` status. |
| `npx seam delegate --pr <n>` | Merge a machine account's pull request when a signed rule covers it, with the bot token in `SEAM_BOT_TOKEN`. Decides again from the checkout. A real write: ask first. |
| `demo/run.sh ["<intent>"]` | Run the whole loop on the live repo: intent, signed requirement, agent fix, verified finding. It opens and merges real pull requests and waits for two signatures. A real write: ask first. `--check` only checks that the run can start, and writes nothing. |
| `npx seam pull` | Fetch deployed-scan bundles from the `seam-bundles` branch into `seam-bundles/` and rebuild the index. |
| `npx seam serve [--port <n>]` | Start the local read API and UI on `127.0.0.1:4174`. It answers this machine only. |
| Open `http://127.0.0.1:4174/drift.html`, `/ledger.html` or `/lenses.html` | With `seam serve` running: the Findings, History and Components screens. Components saves proposals to `seam-proposals/`, which git ignores. |
| Open `http://127.0.0.1:4174/contract.html` | With `seam serve` running: the Reviews screen. Review a pull request that changes a signed file. Sign and Decline post a real review on GitHub as the token's owner, and Publish opens a real pull request. Do not press them in a check without asking first. |
| Open `http://127.0.0.1:4174/dev/components.html` | With `seam serve` running: every base UI element in each state. |
| `npx seam draft input <finding>` | Print what the model step reads about one open finding. |
| `npx seam draft run <finding> --out <file>` | Run the model step through Claude Code and write its draft. Uses your Claude sign-in. The model gets no tools and no GitHub credential. |
| `npx seam draft check <finding> <file>` | Check a draft against its schema, the bundles and the contract. No model. |
| `npx seam draft publish <finding> <file>` | Check a draft, then open a pull request with the bot token in `SEAM_BOT_TOKEN`. A real write: ask first. |
| `npx seam draft eval [--runs <n>]` | Run the six cases in `evals/draft-proposal` against the real model: six calls per run. |
| `npx seam intent input <component> "<sentence>"` | Print what the model reads for one sentence of intent. |
| `npx seam intent run <component> "<sentence>" --out <file>` | Ask the model for one requirement that checks the intent. Uses your Claude sign-in. No tools, no GitHub credential. |
| `npx seam intent check <component> <file>` | Check the answer: it may add or change exactly one requirement, of a kind a script can check. No model. |
| `npx seam intent publish <component> <file>` | Check the answer, then open a pull request with the bot token in `SEAM_BOT_TOKEN`. A real write: ask first. |
| `npx seam intent eval [--runs <n>]` | Run the eight cases in `evals/intent-to-contract` against the real model: eight calls per run. |
| `npx seam implement input <finding>` | Print what the coding agent reads about one finding. |
| `npx seam implement run <finding> --out <file>` | Let the coding agent edit a copy of this commit, and write down every file that differs. Uses your Claude sign-in. No GitHub credential. |
| `npx seam implement check <finding> <file>` | Check a change: only the contract's code and stylesheets, nothing under `.seam/`. No model. |
| `npx seam implement publish <finding> <file>` | Check a change, then open a pull request with the bot token in `SEAM_BOT_TOKEN`. Two attempts per finding. A real write: ask first. |
| `npx seam implement status <finding>` | Where each attempt stands, from the scan's check on it. Exits 1 when an attempt failed. |
| `npx seam-mcp` | Start the MCP server for the checkout in the current folder, over stdio. Four tools: `get_contract`, `list_drift`, `list_usages`, `draft_proposal`. Publishing a draft needs a bot's token in `SEAM_BOT_TOKEN` and opens a real pull request. |
| `npx seam tokens resolve <name>` | Print a token's value and the tokens revision |
| `npm run build --workspace seam-example-checkout` | Build the fixture into `examples/checkout/dist` |

Node runs the TypeScript in `packages/` directly, so there is no build step for them. Relative imports end in `.ts`. Tests sit beside the code as `*.test.ts`. The `any` type is a lint error.
