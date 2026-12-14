// `.seam/dismissed.json`: findings signed off as measurement errors. The file is optional.

import { existsSync } from "node:fs";
import dismissedSchema from "../../../schemas/dismissed.schema.json" with { type: "json" };
import {
  ajv,
  fromSchemaErrors,
  mergeErrors,
  readJson,
  type ValidationError,
} from "./validation.ts";

export interface Dismissal {
  /** Finding key: `<contract>/<requirement>/<scenario>/<check>`. */
  key: string;
  reason: string;
}

export type DismissedResult =
  { ok: true; dismissed: Dismissal[] } | { ok: false; errors: ValidationError[] };

const validateSchema = ajv.compile<Dismissal[]>(dismissedSchema);

export function validateDismissed(value: unknown): DismissedResult {
  if (validateSchema(value)) return { ok: true, dismissed: value };
  return { ok: false, errors: mergeErrors([], fromSchemaErrors(validateSchema.errors)) };
}

/** Reads the dismissed list. A missing file is an empty list. */
export function loadDismissed(path: string): DismissedResult {
  if (!existsSync(path)) return { ok: true, dismissed: [] };
  const json = readJson(path, "dismissed");
  return json.ok ? validateDismissed(json.value) : json;
}
