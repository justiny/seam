// `.seam/owners.json`: who signs changes to signed files that no contract owns, and whether
// one person may count for several groups. The file is optional.

import { existsSync } from "node:fs";
import { join } from "node:path";
import ownersSchema from "../../../schemas/owners.schema.json" with { type: "json" };
import type { OwnerGroup } from "./contract.ts";
import {
  ajv,
  fromSchemaErrors,
  mergeErrors,
  readJson,
  type ValidationError,
} from "./validation.ts";

export const OWNERS_PATH = join(".seam", "owners.json");

export interface Owners {
  /** Whether one person can count for several owner groups (rule S7). */
  allowOverlap: boolean;
  owners: Record<OwnerGroup, string[]>;
  /** Machine accounts. Each counts as a bot, whatever GitHub calls it. */
  agents?: string[];
}

export type OwnersResult =
  { ok: true; owners: Owners | undefined } | { ok: false; errors: ValidationError[] };

const validateSchema = ajv.compile<Owners>(ownersSchema);

export function validateOwners(value: unknown): OwnersResult {
  if (validateSchema(value)) return { ok: true, owners: value };
  return { ok: false, errors: mergeErrors([], fromSchemaErrors(validateSchema.errors)) };
}

/** Reads the owners file. A missing file is `undefined`, not an error. */
export function loadOwners(path: string): OwnersResult {
  if (!existsSync(path)) return { ok: true, owners: undefined };
  const json = readJson(path, "owners");
  return json.ok ? validateOwners(json.value) : json;
}
