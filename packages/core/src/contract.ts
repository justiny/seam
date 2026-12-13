// The one contract loader and validator (INV-8). The CLI, CI, UI and MCP server all call these.

import { readFileSync } from "node:fs";
import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";
import contractSchema from "../../../schemas/contract.schema.json" with { type: "json" };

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
  };
  owners: Record<OwnerGroup, string[]>;
  scenarios: string[];
  outOfScope?: string[];
  requirements: Requirement[];
}

/**
 * Why a contract was refused. `code` is stable and safe to match on.
 * `pointer` is a JSON Pointer (RFC 6901) to the offending value, or "" for the whole file.
 */
export interface ContractError {
  code: string;
  pointer: string;
  message: string;
}

export type ContractResult =
  { ok: true; contract: Contract } | { ok: false; errors: ContractError[] };

const ajv = new Ajv2020({ allErrors: true });
const validateSchema = ajv.compile<Contract>(contractSchema);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function child(pointer: string, key: string | number): string {
  return `${pointer}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

/** Turns one Ajv error into a ContractError that points at the offending field itself. */
function fromSchemaError(error: ErrorObject): ContractError {
  const params: Record<string, unknown> = error.params;
  const missing = params.missingProperty;
  const extra = params.additionalProperty;
  if (error.keyword === "required" && typeof missing === "string") {
    return {
      code: "schema/required",
      pointer: child(error.instancePath, missing),
      message: `"${missing}" is required`,
    };
  }
  if (error.keyword === "additionalProperties" && typeof extra === "string") {
    return {
      code: "schema/additionalProperties",
      pointer: child(error.instancePath, extra),
      message: `"${extra}" is not allowed here`,
    };
  }
  return {
    code: `schema/${error.keyword}`,
    pointer: error.instancePath,
    message: error.message ?? "does not match the schema",
  };
}

/** The schema alone. Exported so tests can show what the schema itself rejects. */
export function schemaErrors(value: unknown): ContractError[] {
  if (validateSchema(value)) return [];
  return (validateSchema.errors ?? [])
    .filter((error) => error.keyword !== "if")
    .map(fromSchemaError);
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

function compare(a: ContractError, b: ContractError): number {
  return a.pointer.localeCompare(b.pointer) || a.code.localeCompare(b.code);
}

/** Validates an already-parsed value. Returns the typed contract, or every reason it was refused. */
export function validateContract(value: unknown): ContractResult {
  const specific = referenceErrors(value);
  const named = new Set(specific.map((error) => error.pointer));
  // A reference check names the failure better than the schema keyword at the same place.
  const general = schemaErrors(value).filter((error) => !named.has(error.pointer));
  const errors = [...specific, ...general].sort(compare);
  if (errors.length > 0) return { ok: false, errors };
  if (validateSchema(value)) return { ok: true, contract: value };
  return {
    ok: false,
    errors: [{ code: "schema/unknown", pointer: "", message: "does not match the schema" }],
  };
}

/** Reads, parses and validates a contract file. */
export function loadContract(path: string): ContractResult {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    return {
      ok: false,
      errors: [{ code: "contract/unreadable", pointer: "", message: reason }],
    };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    return {
      ok: false,
      errors: [{ code: "contract/invalid-json", pointer: "", message: reason }],
    };
  }
  return validateContract(value);
}
