# ADR 0007: Contract shape, validator and error codes

Date: 2026-12-13
Status: Accepted
Phase: P2

## Context

P2's card fixes the seven assertion kinds and asks for a schema, a loader, a validator whose errors carry a code and a JSON pointer, and a hand-written first contract. It leaves the rest of the contract's fields, the validator library and the error codes open. "Contract schema: which fields v0 carries" was an unchecked decision in the plan.

## Decisions

1. **Fields.** A contract has `id`, `revision`, `source` (`code`, `tokens`, optional `design`), `owners` (the three groups), `scenarios`, optional `outOfScope` and `requirements`. Unknown fields are refused everywhere. The addendum sample's `checks` and `policy` fields are not carried (see ADR 0006 for `checks`).
2. **A requirement is `id`, `kind`, and exactly the fields P2's table lists for that kind.** A field that belongs to another kind is refused.
3. **JSON Schema draft 2020-12, validated with Ajv.** `npm view ajv` reported 8.20.0 on the day, and its README lists 2020-12 support through `ajv/dist/2020`. The import was probed under both `tsc` and `node`.
4. **One error shape: `code`, `pointer`, `message`.** `pointer` is an RFC 6901 JSON Pointer to the offending field itself, including a field that is missing or not allowed. Codes are stable and safe to match on:

   | Code | Meaning |
   | --- | --- |
   | `contract/unreadable` | The file could not be read |
   | `contract/invalid-json` | The file is not JSON |
   | `contract/observed-field` | A field named `observed`, at any depth (INV-3) |
   | `contract/unknown-assertion-kind` | `kind` is not one of the seven |
   | `contract/duplicate-requirement-id` | Two requirements share an `id` |
   | `contract/empty-owner-group` | An owner group lists nobody |
   | `schema/<keyword>` | Any other schema failure, named by its JSON Schema keyword |

5. **The schema and the reference checks overlap on purpose.** The schema alone already refuses an unknown kind, an `observed` field and an empty owner group. The reference checks give those failures their own codes, and the named code replaces the schema's keyword code at the same pointer. Tests cover both layers.
6. **Code lives in `packages/core/src/contract.ts`.** The card says `packages/core/contract.ts`. P1 put package code under `src/`.
7. **`seam validate [file...]`** validates the named files, or every `.seam/contracts/*.json` when none are named. It exits 1 if any contract is refused or none are found.
8. **The first contract has six requirements and no `design` reference.** The fixture has no design file, so `source.design` is left out until a reference exists. The padding rule is two requirements (ADR 0006). An `accessible-name` requirement is left for P7 to add by signed pull request.
9. **The contract entered `main` by pull request (INV-2).** Branch protection does not exist until P10, so the invariant is kept by practice here.

## Consequences

- P3 adds the check that each scenario and token named in a contract exists.
- P6 extends `source` with `styles` and `parts`. P8 adds `exceptions`. Each is a schema change and a signed contract change.
- A part name is not checked against the component yet. Nothing in P2 knows the parts.
