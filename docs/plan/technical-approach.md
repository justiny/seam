# Seam: technical approach

Dec 10, 2026 · @Justin Young

## What Seam is

Seam is an experiment in keeping design and code in agreement. It sits between design tools and a codebase as a thin layer. It holds four things: a contract for each component, the sign-offs on each contract, the drift between a contract and production, and a ledger of who decided what.

Seam builds no design tool.&#32;

The interface is prototyped on a [Claude Design canvas](https://claude.ai/artifact/1Na71MeXAv8a6JwUAVaD1w). This doc covers how to build a first version. It was drafted with Claude from a working conversation, and Justin directs and reviews it.\
\
A significant goal to keep in mind that it should complement Figma and Claude Design -- not really compete. The designs illustrate some of this.

### The thesis

Design tools are racing to translate designs into code and back. Seam assumes one of them will get there. Two problems remain after that. People still have to agree on what is right, and someone has to know whether the product still matches. Seam holds the agreement and checks it, whichever tools made the design and the code.

The skill of a designer or a developer is judgment, and agents now do much of the producing. A contract is that judgment written in a form a script can check. Seam is a harness for verifying agent work against it.

The end goal is a demo and an article. If people want more than that, the experiment will have said so.

## Principles

- **Light.** One repo, one small local server and one file database. No hosted services to start.
- **Tested patterns.** Every agent piece uses something with a track record: CI jobs, lint rules, headless browsers, pull request reviews and MCP.
- **Scripts first.** A model runs only where a step needs judgment.
- **People sign.** Agents propose and draft. The platform enforces this, so nobody has to remember it. Over time people sign rules more than single changes, and agents act under those rules.
- **Custom UI.** Web components and Seam's own tokens. No commercial UI packages.
- **Agent-built, human-directed.** Agents write the code. Each decision is written down in the repo.

## What scripts do and what the model does

Scripts produce repeatable observations within a declared set of scenarios. The model writes drafts. People approve requirements and changes. This split keeps results repeatable and cheap, and it puts model errors where review will catch them.

| Job | Done by | How | Why |
| --- | --- | --- | --- |
| Find raw values that match a token | Script | Lint rule over styles and markup | Equal values are observable. Which token was meant can be ambiguous when two tokens share a value. |
| Detect drift | Script | Playwright renders each route and compares computed styles with the contract | Measured under stated conditions. A computed style cannot show where a value came from, so the lint rule checks token binding separately. |
| Check accessibility | Script | axe-core, plus measured contrast and target size | Covers the measurable rules. Keyboard and screen reader checks stay with a named person. |
| Find usages | Script | Import graph from the TypeScript compiler | Shows where a component may be used. Rendered instances come from the declared scenarios. |
| Read props and states | Script | Type definitions and Storybook stories | Covers declared props and authored stories. It does not find every reachable state. |
| Validate contracts and agent output | Script | JSON Schema | A bad shape fails the job. The job also checks references and the base revision. |
| Apply a change | Script | Opens a pull request from validated JSON | The model never writes to a contract |
| Draft a proposal | Model | Reads the finding and the contract, returns a proposed change with its reasoning | A proposal has to explain itself in words |
| Write the "agent's read" on a drift item | Model | Reads the diff, the commit message and the contract | Intent behind a change is a judgment |
| Match a code component to its design component | Model | Compares renders and names, returns a confidence | Names differ and matches are fuzzy |
| Infer intent rules | Model | Turns notes and docs into a checkable rule | Language has to become a test |
| Draft a merge for conflicting proposals | Model | Reads both proposals and the affected usages | A trade-off needs describing |

Three limits apply to every model step:

- It never writes to a contract. Its output becomes a pull request.
- It never produces a measurement. Numbers come from scripts.
- It names its evidence and a confidence, and a person reviews the result.

## What a contract means

A contract states what its owners agree should hold. It is the authority when code, a design file and the contract disagree. Code and design files are evidence for drafting or changing it.

- **Requirements** live in the signed contract.
- **Observations** live in scan bundles. A measured value never becomes a requirement by being measured.
- **Suggestions** from a scan or a model stay outside the contract until someone proposes them.
- **Token rules** sign the binding, such as `space.6`. Each scan records the value that token resolved to.

A finding is a requirement that an observation fails. It moves through four states: open, decided, change pending and verified. Opening a fix does not close a finding. A rescan closes it. A finding can also close as a measurement error or as a scoped exception, each with a reason.

## Storage

Git is the database for everything people sign. Scan bundles hold what each run observed. SQLite is a local index over both.

| What | Where | Notes |
| --- | --- | --- |
| Contracts | `.seam/contracts/<Component>.json` in the product repo | Validated by a JSON Schema. Git supplies versions, history and diffs. |
| Delegation rules | `.seam/rules/` | Signed the same way as contracts |
| Agent prompts and schemas | `.seam/agents/<name>/` | Reviewed like any other code |
| Tokens | Wherever the repo already keeps them | Seam reads them and keeps no copy |
| Decisions | Git history of `.seam/` | Each signed change is a merged pull request |
| Scan results, drift findings, usage index | SQLite file, not committed | A local query index, rebuilt from scan bundles |

Three kinds of record sit outside those files:

- **Reviews and discussion** stay in GitHub, on the pull request.
- **Scan bundles** are one JSON file per run. Each holds the run ID, the code, contract and token revisions, the scenarios covered and the observations. Hosted CI, the Spark and local runs all write this format, and the local app imports bundles on request. Bundles are kept, because a later scan cannot rebuild what production looked like yesterday.
- **Closed findings** keep their reason and a link to the bundle that verified them.

## Signatures

A signature is a pull request approval. Every contract change is a pull request that touches a file under `.seam/`.

- **Designers never open GitHub.** The Seam UI shows the proposal and a Sign button. Signing submits the approval through the GitHub API with that person's own token, so GitHub records their name.
- **Each owning group must sign.** The contract file lists its owners by concern: appearance, behavior and accessibility. Concerns replace job titles, and one person can hold more than one. A required check, `seam/signatures`, reads the pull request's approvals and passes once it finds one from each group.
- **The proposer's signature is the authorship.** GitHub does not let an author approve their own pull request, which matches "signed as proposer" in the design.
- **Agents cannot sign.** The signatures check counts approvals only from the people listed as owners, so an approval from a bot account counts for nothing. The model step runs without GitHub credentials, and a script opens the pull request from its output.

A signature approves a finished revision, and merging makes that revision the current contract. v0 accepts only complete proposals, so design frames, implementation evidence and manual checks are attached before anyone signs.

- **One pull request can change a contract and its code together.** Its checks run the new code against the new contract. Production stays checked against the contract of the build it runs.
- **A change to the contract file after an approval resets that approval.**
- **A person who asks a script to open a proposal still approves it** like any other owner, since the script is the author.

Three GitHub facts shape this design, each checked against GitHub's docs on 2026-12-11. A CODEOWNERS line with several owners is satisfied by any one of them, which is why the check does the counting. Opening a pull request and approving one need the same token permission, so the token cannot be the boundary. Branch protection on a private repo needs GitHub Pro or a higher plan. Every signer also needs a GitHub account with access to the repo, designers included.

## Agent runtime

Agents are CI jobs. Nothing runs between jobs, so there is no agent server to host.

1. A pull request, a deploy or the nightly schedule starts a job.
2. Scripts run and record their findings.
3. A finding that needs judgment starts a model step. The step gets a prompt file, a list of allowed tools and the finding.
4. The model returns JSON. A JSON Schema validates it, and an invalid result fails the job.
5. A script turns the result into a pull request, a comment or a check.
6. A person signs or declines.

Each agent is a folder under `.seam/agents/` holding a prompt, an output schema and a tool allowlist. Claude Code in headless mode or the Claude Agent SDK runs the model step. Check the current docs for both before choosing.

### Output format

Agent output is plain structured data checked by JSON Schema, such as a proposal or a finding. It is not A2UI. A2UI has an agent describe interface for a client to render. Seam's agents return data, and Seam's own components decide how it looks. The principle is the same one the Altitude demo uses: the model fills a constrained shape and ordinary code does the rest. A2UI would only matter if agents were asked to compose screens.

### Runners and cost

GitHub Actions is cheap at this size and gets expensive with volume. The nightly render sweep is the volume.

| Setup | Cost | Source |
| --- | --- | --- |
| Public repo, standard hosted runners | Free | [GitHub billing docs](https://docs.github.com/en/billing/concepts/product-billing/github-actions) |
| Private repo, hosted Linux runner | $0.006 per minute after the included usage | Same page |
| Included usage on a private repo | $12 a month on GitHub Free, $18 on Pro. About 2,000 or 3,000 Linux minutes. | Same page |
| Self-hosted runner, such as the Spark | No GitHub charge today | Same page |

GitHub announced a $0.002 per minute charge for self-hosted runners in December 2025 and postponed it with no new date ([GitHub changelog](https://github.blog/changelog/2025-12-16-coming-soon-simpler-pricing-and-a-better-experience-for-github-actions/)). Pricing was read on 2026-12-10 from stored copies of both pages.

The plan that follows: pull request checks run on hosted runners inside the included usage, and the nightly sweep was to run on the Spark. The repo is public (ADR 0004), so the sweep runs on a hosted runner instead and the Spark is not a runner (A9 in the build plan). Keep a self-hosted runner off any public repo that accepts outside pull requests, because those jobs would run on your hardware.

## MCP server

The MCP server starts with four tools, built on the official TypeScript SDK and run locally over stdio. It reads the same files and SQLite database as the UI.

| Tool | What it does |
| --- | --- |
| `get_contract` | Returns a component's contract and its sign-off state |
| `list_drift` | Returns open drift findings, for one component or all |
| `list_usages` | Returns where a component is used |
| `draft_proposal` | Validates a proposed change against the current contract revision and opens a pull request. It reuses an open pull request for the same finding. |

There is no tool for signing. Every result carries the contract revision and the time of the latest scan, so an agent sees the same context a person does. A remote transport, rules and more tools can come once these four prove useful.

## Interface

The UI runs locally. One command in the repo starts a small server and opens the app in a browser.

- **Data.** The server reads `.seam/`, the SQLite file and the GitHub API. Identity is the person's existing GitHub token, so the sign-in flow in the prototype waits.
- **Components.** Web components, written for Seam. Tokens are CSS custom properties. The build step stays as small as possible.
- **Design reference.** The canvas prototype sets the look: one quiet column, thin rules, orange only for what needs a person, and a blank cell where nothing is open.
- **Its own rules.** The UI meets the accessibility rules it checks in others: 44px targets and 4.5:1 text contrast. The 44px rule is Seam's own policy. WCAG 2.2 AA asks for 24px.

The first screens are Lenses, Contract with its Sign button, Drift and the Ledger. Each view states its coverage, such as how many scenarios were checked, on which build and when. A blank cell then means nothing is open within that coverage, and it cannot be mistaken for something never scanned.

## Scope of v0

v0 tests one question on one repo and one component. Does an approved contract make a disagreement between design and code easier to understand, decide and verify than a pull request alone? The first contract is written by hand from a chosen design reference. Inferring contracts from existing sources waits.

| In v0 | Waits |
| --- | --- |
| Contract schema and one contract file | Figma plugin and Figma reads |
| Token lint and render check in CI | Publishing to Claude Design |
| `seam/signatures` required check | Slack sign-off |
| MCP server with four tools | Teams, queues, ownership and rollout |
| One model step: draft a proposal | Delegation rules |
| Lenses, Contract, Drift and Ledger screens | Sign-in, hosting and the first-scan flow |

The definitions, sample files and acceptance cases for v0 are in v0 addendum.

### After v0

v0 detects and drafts. The experiment that follows makes the flow agentic, in four phases listed in the technical build plan.

- **Intent to contract.** A person states intent in words, and an agent drafts the contract change.
- **Contract to code.** An agent implements a signed change, and the checks confirm it.
- **Delegation rules.** People sign a rule once, and agents act under it without a signature each time.
- **Demo and article.**

The shortest path to a demo is phases 0 to 11 and the model step. It runs in a terminal and pull requests. The four screens and the MCP server can follow.

## Open dec&#32;&#32;

- [x] Contract schema: which fields v0 carries. Everything else reads this file, so it comes first. Decided in ADR 0007.
- [x] Which repo, component and design reference to try it on, and who reviews. Altitude is a candidate. Decided: the checkout fixture in this repo (ADR 0001), reviewed by Justin alone (ADR 0005).
- [x] Public or private repo. This sets the Actions cost and whether the Spark can safely be a runner. A private repo also needs GitHub Pro for the required check. Decided: public (ADR 0004).
- [x] Lit or plain custom elements for the web components. Decided: plain custom elements (ADR 0018).
- [x] Claude Code headless or the Agent SDK for model steps. Decided: Claude Code headless (ADR 0023).
- [x] Where scan bundles are kept and for how long: CI artifacts, a branch, or a folder on the Spark. Decided: the `seam-bundles` branch (ADR 0016).

## Sources

- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions), GitHub Docs
- [Update to GitHub Actions pricing](https://github.blog/changelog/2025-12-16-coming-soon-simpler-pricing-and-a-better-experience-for-github-actions/), GitHub changelog

* [Create a review for a pull request](https://docs.github.com/en/rest/pulls/reviews#create-a-review-for-a-pull-request), GitHub Docs
* [About code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners#codeowners-and-branch-protection), GitHub Docs
* [About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches), GitHub Docs

Tool names in this doc (Playwright, axe-core, the MCP TypeScript SDK, Claude Code headless mode, the Agent SDK) are from general knowledge and were not checked against current docs.
