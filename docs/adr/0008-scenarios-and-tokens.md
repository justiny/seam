# ADR 0008: Scenario shape, token lookup and cross-file validation

Date: 2026-12-13
Status: Accepted
Phase: P3

## Context

P3's card asks for a scenario schema and list, a token resolver that returns a value and a revision, and for `seam validate` to check that each scenario and token a contract names exists. The addendum's sample scenario names its fixture by file path, while the fixture app selects one by name with `?fixture=`. The card settles neither that nor the revision's form.

## Decisions

1. **A scenario has the seven fields from the addendum: `id`, `route`, `locator`, `state`, `fixture`, `viewport` and `theme`.** The file is a top-level array at `.seam/scenarios.json`. Unknown fields are refused and ids must be unique.
2. **`fixture` is a name, not a path.** The scanner will pass it to the target as `?fixture=<name>`. `route` therefore carries no query string, and the schema refuses one. This resolves the mismatch between the addendum's `fixtures/plans.json` and the fixture app's `?fixture=plans`.
3. **`viewport` stays a string such as `1280x800`,** as in the addendum. `theme` is `light` or `dark`.
4. **`loadTokens(path)` then `resolveToken(tokens, name)`.** The card writes `resolveToken(name)`, but a lookup needs to know which file. A contract names its tokens file in `source.tokens`.
5. **The tokens revision is the first 12 hex characters of the SHA-256 of the file's bytes.** Any change to the file, including whitespace, changes it.
6. **A token name is a dotted path to a string leaf.** A group such as `space` is not a token. The file shape is the one from ADR 0002.
7. **Cross-file checks live in core as `validateWorkspace(root, files?)`,** so the CLI and later CI, the UI and the MCP server share them (INV-8). New codes:

   | Code | Meaning |
   | --- | --- |
   | `scenarios/unreadable`, `scenarios/invalid-json` | The scenario list could not be read or parsed |
   | `scenarios/duplicate-id` | Two scenarios share an `id` |
   | `contract/unknown-scenario` | A contract names a scenario the list does not have |
   | `contract/unknown-token` | A requirement names a token the tokens file does not have |
   | `contract/tokens-unusable` | The contract's tokens file is missing or malformed |
   | `tokens/unreadable`, `tokens/invalid-json`, `tokens/invalid-shape` | Reported by `loadTokens` |

8. **A contract that fails its own schema is not checked for references.** Its shape is unknown, so the first failure is the useful one.
9. **`seam tokens resolve <name>` uses the tokens file the repo's contracts name.** When they name more than one, or none, it asks for `--file`.
10. **Shared helpers moved to `packages/core/src/validation.ts`:** the error shape, the Ajv instance and JSON reading. `ContractError` remains as a name for the shared `ValidationError`.

## Consequences

- P5 must build each URL as `target + route + ?fixture=<name>` and parse `viewport`.
- A locator is not checked against the page here. P5 reports one that matches nothing as `notChecked`.
