# ADR 0022: The MCP server

Date: 2026-12-14
Status: Accepted
Phase: P17

## Context

P17's card asks for `packages/mcp`: a stdio server on the official MCP TypeScript SDK with four tools, `get_contract`, `list_drift`, `list_usages` and `draft_proposal`. It leaves open which SDK package that is today, what "sign-off state" and "static import sites" mean, where the bot token comes from, and what a draft needs beyond the patch.

## Decisions

1. **The SDK is `@modelcontextprotocol/server`, with `@modelcontextprotocol/client` for tests only.** The SDK's README and the npm registry, read on 2026-12-14, say the SDK split into these packages at version 2 and that this is the stable line. The older single package is in maintenance. Versions are whatever `npm install` resolved, recorded in the lockfile.
2. **The server starts with `serveStdio` and a factory**, as the SDK's docs prefer. It is the command `seam-mcp`, run in the checkout. Nothing writes to standard output but the protocol.
3. **The tools are plain functions over core.** `createTools` calls `readFindings`, `loadContract`, `checkProposal` and `readReview`, the same functions the local server calls (INV-8). The MCP layer only declares inputs and wraps results.
4. **Every result is the local server's envelope.** `readEnvelope` moved from the server into core, and both use it: contract revisions, the latest scan's run, build and time, its coverage, then `data` or `error`. An error result also sets the protocol's `isError`.
5. **A result goes out twice**: as JSON text, and as structured content. A test asserts the two agree.
6. **`get_contract`'s sign-off state** is the signed revision, the owners by group, and each open pull request that changes the contract with which groups have signed. That last part is `readReview`, so it is the policy CI runs. Without GitHub it says `unavailable` with the reason, and the rest still answers.
7. **`list_drift` returns every finding with its state**, not only open ones, as the build plan's card says. The technical approach says "open drift findings"; the build plan wins. It also says whether GitHub was read, since without it no finding can read `change-pending`.
8. **`list_usages` has two kinds, labelled.** `scenario`: each scenario the contract lists, with its configuration, or null when nothing configures it. `import`: each source file that imports the contract's source file by a relative path, found by a plain text scan, with its line.
9. **`draft_proposal` takes `baseRevision` and `reason` as well.** The card's signature lists `component, patch, findingKey?, publish?`. Rejecting a stale draft needs the revision the draft was written against, and a proposal needs a reason for the people who sign. Both are required.
10. **A draft that is not published is only checked.** Nothing is saved. The answer says it is valid and what revision it would produce.
11. **The bot token is `SEAM_BOT_TOKEN`, and nothing else publishes.** The person's token (`GITHUB_TOKEN` or `gh`) is used for reads only. Without a bot token, publishing is refused with `proposal/no-bot-token`.
12. **A token whose owner is an owner here cannot publish.** Seam cannot tell whose token is in a variable. It can ask GitHub who the token belongs to, and refuse when that login is in any owner group on the default branch (`proposal/author-is-owner`). This is what S5 needs: the author of an agent's pull request counts for no group.
13. **One open pull request per finding.** With a `findingKey`, publishing first looks for an open pull request whose description has `Seam-Finding: <key>` and returns it, marked `reused`. A new one carries that line, which is also what turns the finding `change-pending`. Without a finding key, each publish opens a new pull request.
14. **Publishing shares its checks and its write path with the Contract screen.** One function validates against the default branch, makes the branch, the commit and the pull request. The branch is `seam/draft-<contract>-r<revision>-<time>`.
15. **No tool signs, approves or merges.** There is no such tool, and a test asserts no review is posted.
16. **A component is a plain name.** Anything that is not a lowercase id is answered `contract/unknown`, so a tool cannot be pointed at another file.

## Limits

- **No publish has run against the real GitHub.** There is no bot account. Publishing is tested with a real MCP client against a fake GitHub.
- The import scan reads one line at a time and follows no aliases, re-exports or package names. It can miss a use. It labels what it found; it does not claim the list is complete.
- `get_contract` reads every open pull request's files. That is fine for a few and slow for many.
- A finding key is checked to belong to the contract. It is not checked to exist.
- The usage scan walks the whole checkout on each call, skipping `node_modules`, `dist` and dot folders.

## Out of scope

A remote transport, and tools for rules or ownership, as the card says.

## Amendment 2026-12-14: the live check

`draft_proposal` with `publish` was called twice over stdio against the real repo, with the bot's token in `SEAM_BOT_TOKEN`. The first call opened pull request 29 as `seam-bot`. The second returned the same pull request. Without the token, the same call answered `proposal/no-bot-token`.
