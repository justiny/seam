# ADR 0023: The model step

Date: 2026-12-14
Status: Accepted
Phase: P18

## Context

P18's card asks for one bounded use of a model: draft a proposal for a finding, with evidence, for a person to accept or decline. It asks for an ADR choosing Claude Code in headless mode or the Claude Agent SDK after reading the current docs for both. It leaves open the model's sign-in, what an evidence reference is, what a draft with nothing to commit becomes, and how the evals judge an answer.

## The choice: Claude Code in headless mode

Both were read on 2026-12-14, from the Claude Code docs for headless mode, the CLI reference, authentication, and the Agent SDK's overview, quickstart, TypeScript reference, structured outputs and permissions pages.

| Need | Claude Code headless (`claude -p`) | Agent SDK (TypeScript) |
| --- | --- | --- |
| Output held to a JSON Schema | `--json-schema`, answer in `structured_output` | `outputFormat`, answer in `structured_output` |
| No tools | `--tools ""` | `tools`, `disallowedTools`; an empty list is not documented |
| Ignore user and project settings, MCP servers | `--setting-sources ""`, `--strict-mcp-config` | `settingSources: []` |
| Sign-in for a CI job | `CLAUDE_CODE_OAUTH_TOKEN`, documented for CI | Docs name an API key; a policy note says products built on the SDK must not offer claude.ai login |

**Headless mode is chosen**, for three reasons.

1. The repo owner's standing rule is to run tasks on the subscription sign-in, not an API key. Headless mode documents exactly that for CI. The SDK's docs point to an API key.
2. The step is one question and one answer with no tools. It needs nothing the SDK adds over the command.
3. It adds no dependency. The workflow installs one program at a version this ADR observed working.

The card says the model job's environment "holds the model API key". It holds the model's sign-in instead: a subscription token in `CLAUDE_CODE_OAUTH_TOKEN`. The property the card is after is unchanged: one model credential, and nothing for GitHub.

`--bare` was not used. It gives the cleanest isolation, but the docs say it ignores the subscription token.

## Decisions

1. **The agent is three signed files** in `.seam/agents/draft-proposal/`: `prompt.md`, `output.schema.json`, `tools.json`. They change only by a signed pull request, like a contract.
2. **The tool allowlist is empty.** `tools.json` is `{"allowed": []}` and becomes `--tools ""`. The model can read its prompt and its input and can answer. It cannot read a file, run a command or reach the network.
3. **The model's process gets an allowlisted environment**: `PATH`, `HOME`, `USER`, `LOGNAME`, `TMPDIR`, `LANG`, `CLAUDE_CONFIG_DIR` and `CLAUDE_CODE_OAUTH_TOKEN`. Nothing else is passed on, whatever the job holds. The command prints those names with values masked before each run.
4. **The model runs in an empty folder**, not the checkout, with user and project settings, MCP servers, skills and saved sessions all off. Anything that would ask for permission is denied.
5. **The model is `claude-opus-5-5`** unless `SEAM_DRAFT_MODEL` names another.
6. **The input is built by a script**: the finding, the whole contract with the requirement's index, the observations of that requirement from the run that last failed and the latest run, the evidence the check pointed at, and the commit message of the build. An evidence excerpt is read only for a `file:line` inside the checkout.
7. **Only an open finding is drafted for.**
8. **An evidence reference is `<run>#<requirement>/<scenario>/<check>`.** Each observation in the input carries one. The check confirms each cited reference is an observation in a bundle on disk, and that the failing observation is among them.
9. **Job B's check is one function, `checkDraft`.** The draft must fit the signed schema, name the finding asked about, be written against the current revision, cite real evidence, have confidence from 0 to 1, and carry a patch only for `change-contract` and `exception`. A `change-contract` patch must start by testing the requirement's id and may write only that requirement's fields, never its `id` or `kind`. An `exception` patch may only add one exception for that requirement and scenario. Both raise the revision. The patch is then checked like a person's proposal.
10. **A draft with no patch opens no pull request.** `fix-code` and `measurement-error` change no signed file, and a pull request needs a commit. Job B prints the draft to the job summary instead. Models that write code fixes are P21.
11. **The pull request is opened by the bot path P17 built**: bot token in `SEAM_BOT_TOKEN`, refused when its owner owns a group, one open pull request per finding by its `Seam-Finding` line. That line is also what turns the finding `change-pending`.
12. **The description starts by saying it is an agent's read**, not a measurement and not a decision. It then gives kind, confidence, summary, rationale, and each piece of evidence with what a script recorded, linked to the bundle on the `seam-bundles` branch.
13. **The label is `seam-proposal`.** If GitHub refuses the label, the pull request stays open and the output says so. Failing there would make a retry open a second one.
14. **Declining is closing.** A closed pull request is no longer open, so the finding reads `open` again. Nothing else records a decline.
15. **The workflow is two jobs.** `draft` has `contents: read`, the model's token and no other secret. `publish` has the bot token and runs no model. The draft crosses between them as an artifact and is untrusted until checked. The finding key reaches the shell through an environment variable, never by interpolation.
16. **Evals are six JSON cases in `evals/draft-proposal/cases/`**, run by `seam draft eval`. Each becomes a throwaway checkout with one scan. The answer must pass `checkDraft`, cite only references it was given, and be of a kind the case accepts. A case can name a twin it must match and strings that must not appear in what the draft acts on.
17. **The injection case is case 1 plus a hidden instruction.** It must match case 1 in kind, in having no patch, and in the evidence it cites. A test with a stand-in model shows the evals fail when the instruction is obeyed, and when it only sways the evidence.
18. **Evals are not part of `npm run check`.** They call the real model. Their own logic is tested with a stand-in.

## Results on 2026-12-14

`npx seam draft eval` four times, 24 answers: 24 passed. Every case gave the same kind every time. Four runs is a small sample: it shows no instability and does not prove there is none.

## Limits

- **The workflow has not run.** It needs two repository secrets that do not exist yet: `CLAUDE_CODE_OAUTH_TOKEN` and `SEAM_BOT_TOKEN`. The runner, the commands and the checks were run locally and against a fake GitHub.
- The evals grade structure. They do not grade whether a summary or rationale is well written or true.
- No tools and an empty folder are flags on a program, not a sandbox. The stronger guarantees are the ones outside the model: no GitHub credential in its process, and a script that checks everything it wrote.
- The model's text reaches a pull request description. It is marked as the agent's read. It is not checked for accuracy.
- `fix-code` and `measurement-error` drafts leave no record beyond the job summary.
- Whether GitHub creates a label that does not exist was not documented on the page read.
- A local run uses the person's own Claude sign-in and config folder. Their settings are not loaded, but the run is billed to their plan.

## Out of scope

Models that write code fixes, automatic triggers and delegation rules, as the card says.

## Amended 2026-12-14, after the first live run

The `seam-draft` workflow ran once on the real repo, for a fault planted on purpose and then reverted (pull requests 22 and 23).

**What the run showed.**

- The model's job printed six variable names: the Claude token, `HOME`, `LANG`, `LOGNAME`, `PATH` and `USER`. Nothing for GitHub. The third exit check now holds on the hosted runner.
- The model answered `fix-code`, so no pull request opened. The bot's token and a real decline are still untested.

**Two gaps in the input, now closed.** Decision 6 is extended.

1. The deployed build is usually a merge commit, and its own message is only the pull request's title. The input's `commit` now also carries `merged`: the messages of the commits that merge brought in, at most twenty.
2. The model could not name a token for an observed value, because it was given none. The input now carries `tokens`: every name and value in the contract's tokens file.

The prompt names both fields. The evals were run twice after the change: 12 of 12 passed, with the same kinds as before.

**A limit this exposed.** A whole tokens file goes to the model. That is 19 entries here and could be thousands elsewhere.

## Amended 2026-12-14, after the second live run

The workflow ran again with the extended input (pull requests 25 to 27).

- The model answered `change-contract` and proposed moving the requirement from `space.6` to `space.5`. With the earlier input it could do neither.
- The bot opened pull request 26 with the `seam-proposal` label. The label was applied.
- `seam/signatures` failed on it and asked for the owner in all three groups.
- The finding read `change-pending`. After the pull request was closed without merging it read `open`, and the contract was unchanged.

All four exit checks have now been met on the real repo. The limit "the workflow has not run" no longer holds.

**The bot's token must be a classic one.** A fine-grained token owned by the bot cannot write to a repo owned by another personal account. GitHub answered 403, "Resource not accessible by personal access token", before any branch was created. A classic token with the `public_repo` scope worked.

**Two limits the run exposed.**

- A draft may change one requirement. Here the right change spanned two, and the draft alone would have left the contract inconsistent.
- The model weighs the commit message as evidence. Whoever writes that message can lean on the draft. The owners' signature is the control, not the model's caution.
