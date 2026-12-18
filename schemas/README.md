# Schemas

JSON Schemas for the files Seam reads and writes. One validator loads them for the CLI, CI, UI and MCP server (INV-8).

| File | Validates |
| --- | --- |
| `contract.schema.json` | A contract under `.seam/contracts/` |
| `scenarios.schema.json` | The scenario list, `.seam/scenarios.json` |
| `bundle.schema.json` | A scan bundle |
| `owners.schema.json` | `.seam/owners.json` |
| `rule.schema.json` | A delegation rule under `.seam/rules/` |
| `attestation.schema.json` | A hand-test record under `.seam/attestations/` |
| `dismissed.schema.json` | `.seam/dismissed.json` |

Model output is not validated here. Each agent's schema sits beside its prompt, at `.seam/agents/<name>/output.schema.json`.
