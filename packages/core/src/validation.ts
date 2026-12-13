// Shared by every validator in core: one error shape, one Ajv instance, one way to read JSON.

import { readFileSync } from "node:fs";
import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";

/**
 * Why a file was refused. `code` is stable and safe to match on.
 * `pointer` is a JSON Pointer (RFC 6901) to the offending value, or "" for the whole file.
 */
export interface ValidationError {
  code: string;
  pointer: string;
  message: string;
}

export const ajv = new Ajv2020({ allErrors: true });

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Appends one escaped segment to a JSON Pointer. */
export function child(pointer: string, key: string | number): string {
  return `${pointer}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

/** Turns one Ajv error into a ValidationError that points at the offending field itself. */
function fromSchemaError(error: ErrorObject): ValidationError {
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

/** Ajv's errors for the last failed validation, without the noise from `if`. */
export function fromSchemaErrors(
  errors: readonly ErrorObject[] | null | undefined,
): ValidationError[] {
  return (errors ?? []).filter((error) => error.keyword !== "if").map(fromSchemaError);
}

/**
 * Merges named errors with schema errors. A named error replaces the schema's keyword
 * error at the same pointer, because it says more. The result is sorted, so output is stable.
 */
export function mergeErrors(
  named: ValidationError[],
  schema: ValidationError[],
): ValidationError[] {
  const pointers = new Set(named.map((error) => error.pointer));
  return [...named, ...schema.filter((error) => !pointers.has(error.pointer))].sort(
    (a, b) => a.pointer.localeCompare(b.pointer) || a.code.localeCompare(b.code),
  );
}

export type JsonResult = { ok: true; value: unknown } | { ok: false; errors: ValidationError[] };

/** Reads and parses a JSON file. Failures are coded `<prefix>/unreadable` and `<prefix>/invalid-json`. */
export function readJson(path: string, prefix: string): JsonResult {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return { ok: false, errors: [{ code: `${prefix}/unreadable`, pointer: "", message }] };
  }
  try {
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return { ok: false, errors: [{ code: `${prefix}/invalid-json`, pointer: "", message }] };
  }
}
