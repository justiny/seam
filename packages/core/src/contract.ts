// The one contract loader and validator (INV-8). The CLI, CI, UI and MCP server all call these.

import contractSchema from "../../../schemas/contract.schema.json" with { type: "json" };
import {
  ajv,
  child,
  fromSchemaErrors,
  isRecord,
  mergeErrors,
  readJson,
  type ValidationError,
} from "./validation.ts";

export const ASSERTION_KINDS = [
  "token-binding",
  "style-equals-token",
  "min-size",
  "max-count",
  "largest-text",
  "accessible-name",
  "manual",
] as const;

export type AssertionKind = (typeof ASSERTION_KINDS)[number];

export const OWNER_GROUPS = ["appearance", "behavior", "accessibility"] as const;

export type OwnerGroup = (typeof OWNER_GROUPS)[number];

interface TokenRule {
  id: string;
  part: string;
  property: string;
  token: string;
}

export type Requirement =
  | (TokenRule & { kind: "token-binding" })
  | (TokenRule & { kind: "style-equals-token" })
  | { id: string; kind: "min-size"; part: string; width: number; height: number }
  | { id: string; kind: "max-count"; part: string; selector: string; max: number }
  | { id: string; kind: "largest-text"; part: string; than: string[] }
  | { id: string; kind: "accessible-name"; part: string; pattern: string }
  | { id: string; kind: "manual"; statement: string };

export interface Contract {
  id: string;
  revision: number;
  source: {
    code: string;
    tokens: string;
    design?: { ref: string; revision: string };
    /** Stylesheets the binding check reads. */
    styles?: string[];
    /** Part name to the selector its rules use in those stylesheets. */
    parts?: Record<string, string>;
  };
  owners: Record<OwnerGroup, string[]>;
  scenarios: string[];
  outOfScope?: string[];
  requirements: Requirement[];
}

/** Kept as a name for callers. Every validator in core reports errors in this shape. */
export type ContractError = ValidationError;

export type ContractResult =
  { ok: true; contract: Contract } | { ok: false; errors: ContractError[] };

const validateSchema = ajv.compile<Contract>(contractSchema);

/** The schema alone. Exported so tests can show what the schema itself rejects. */
export function schemaErrors(value: unknown): ContractError[] {
  return validateSchema(value) ? [] : fromSchemaErrors(validateSchema.errors);
}

/** INV-3: no field named `observed`, at any depth. */
function observedFields(value: unknown, pointer: string): ContractError[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => observedFields(item, child(pointer, index)));
  }
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([key, item]) => {
    const at = child(pointer, key);
    const here: ContractError[] =
      key === "observed"
        ? [
            {
              code: "contract/observed-field",
              pointer: at,
              message: "a contract holds requirements only; observed values live in scan bundles",
            },
          ]
        : [];
    return [...here, ...observedFields(item, at)];
  });
}

/** Checks the schema cannot name well: they give each failure its own code. */
function referenceErrors(value: unknown): ContractError[] {
  const errors = observedFields(value, "");
  if (!isRecord(value)) return errors;

  if (isRecord(value.owners)) {
    for (const group of OWNER_GROUPS) {
      const logins = value.owners[group];
      if (Array.isArray(logins) && logins.length === 0) {
        errors.push({
          code: "contract/empty-owner-group",
          pointer: `/owners/${group}`,
          message: `owner group "${group}" lists nobody`,
        });
      }
    }
  }

  if (Array.isArray(value.requirements)) {
    // A token-binding is checked in source, so the contract must say where the source is.
    const source = isRecord(value.source) ? value.source : {};
    const parts = isRecord(source.parts) ? source.parts : {};
    const bindings = value.requirements.flatMap((requirement: unknown, index) =>
      isRecord(requirement) && requirement.kind === "token-binding" ? [{ requirement, index }] : [],
    );
    if (bindings.length > 0 && source.styles === undefined) {
      errors.push({
        code: "contract/missing-styles",
        pointer: "/source/styles",
        message: "a token-binding requirement needs source.styles, the stylesheets to read",
      });
    }
    for (const { requirement, index } of bindings) {
      const part = requirement.part;
      if (typeof part !== "string" || Object.hasOwn(parts, part)) continue;
      errors.push({
        code: "contract/unmapped-part",
        pointer: `/requirements/${index}/part`,
        message: `part "${part}" has no selector in source.parts`,
      });
    }

    const kinds: readonly string[] = ASSERTION_KINDS;
    const firstSeen = new Map<string, number>();
    value.requirements.forEach((requirement: unknown, index) => {
      if (!isRecord(requirement)) return;
      const { id, kind } = requirement;
      if (typeof kind === "string" && !kinds.includes(kind)) {
        errors.push({
          code: "contract/unknown-assertion-kind",
          pointer: `/requirements/${index}/kind`,
          message: `"${kind}" is not an assertion kind; use one of: ${kinds.join(", ")}`,
        });
      }
      if (typeof id !== "string") return;
      const first = firstSeen.get(id);
      if (first === undefined) {
        firstSeen.set(id, index);
      } else {
        errors.push({
          code: "contract/duplicate-requirement-id",
          pointer: `/requirements/${index}/id`,
          message: `requirement id "${id}" is already used at /requirements/${first}/id`,
        });
      }
    });
  }

  return errors;
}

/** Validates an already-parsed value. Returns the typed contract, or every reason it was refused. */
export function validateContract(value: unknown): ContractResult {
  const errors = mergeErrors(referenceErrors(value), schemaErrors(value));
  if (errors.length > 0) return { ok: false, errors };
  if (validateSchema(value)) return { ok: true, contract: value };
  return {
    ok: false,
    errors: [{ code: "schema/unknown", pointer: "", message: "does not match the schema" }],
  };
}

/** Reads, parses and validates a contract file. */
export function loadContract(path: string): ContractResult {
  const json = readJson(path, "contract");
  return json.ok ? validateContract(json.value) : json;
}
