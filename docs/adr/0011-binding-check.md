# ADR 0011: The binding check

Date: 2026-12-13
Status: Accepted
Phase: P6

## Context

P6's card asks for a check that parses the stylesheets in the contract's `source.styles` with PostCSS, a hand-written map from part to selector in `source.parts`, and three failure outcomes with file-and-line evidence. It leaves open which rules count, what counts as "the token", which scenario a source-level result belongs to, and which checkout is read.

## Decisions

1. **`source.styles` is a list of repo-relative stylesheets and `source.parts` maps a part name to a CSS selector.** Both are optional in the schema. A contract with a `token-binding` requirement must have `styles` (`contract/missing-styles`) and a selector for each part a binding names (`contract/unmapped-part`). `seam validate` also refuses a stylesheet that does not exist (`contract/unknown-stylesheet`).
2. **PostCSS parses the stylesheets.** `npm view postcss` reported 8.5.35 on the day. `parse`, `walkRules`, `selectors`, `walkDecls` and source positions were read from that version's types.
3. **A rule counts when one of its selectors is exactly the mapped selector,** with quotes and whitespace evened out. A descendant, a pseudo-class or a longer compound is a different selector. Rules inside at-rules count.
4. **Every declaration of the property in those rules must be exactly `var(--<token>)`.** The token's custom property is its name with dots as hyphens (ADR 0002). One literal in a media query fails the requirement. Evidence is the first declaration that breaks the rule.
5. **Anything else is classified in this order:** `other token <name>` for a bare `var()` of a different custom property, named as a token when the tokens file has it; `literal <value>` for everything else. A `var()` with a fallback, inside `calc()`, or beside another value is a literal, because part of the value no longer comes from the token.
6. **`not declared`** means no counted rule declares the property. Evidence is the rule's line when the selector was found, otherwise the first stylesheet.
7. **The property name must match exactly.** `padding-left` is not `padding`. Shorthand and longhand interplay is out of scope for v0.
8. **A binding result is reported once for each checked scenario the contract names.** It is read from source and holds in all of them, but INV-5 wants a scenario on every observation, and a scenario that did not run gets no observations (INV-6). With no scenario checked, the bundle reports no bindings.
9. **Observations are ordered by scenario, then contract, then the requirement's place in the contract,** so a binding sits beside its rendered twin.
10. **The check reads the checkout the scan runs from.** A pull request scan reads the pull request's stylesheet. A deployed scan must run from a checkout of the deployed commit, which P11 arranges.
11. **Binding evidence is `<file>:<line>`, a source reference.** Screenshot evidence is a file name in the run's folder. The CLI tells them apart by the run's list of files.
12. **A stylesheet that cannot be parsed fails the scan** with `scan/binding-failed` and writes no bundle.
13. **The contract moved to revision 2** to gain `source.styles` and `source.parts`, by pull request (INV-2).
14. **The fixture's server takes an optional directory,** so a test can serve a variant of the built fixture.

## Consequences

- The fixture now yields five failing observations: binding and rendered padding in each of two scenarios, and the long list.
- A component styled another way (CSS-in-JS, utility classes) needs a different reader. That is out of scope.
