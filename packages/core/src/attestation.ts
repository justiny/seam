// Attestations: a named person's record that they verified a manual requirement by hand,
// for one contract revision. They are signed files and change only by pull request (INV-2).

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import attestationSchema from "../../../schemas/attestation.schema.json" with { type: "json" };
import {
  ajv,
  fromSchemaErrors,
  mergeErrors,
  readJson,
  type ValidationError,
} from "./validation.ts";

export const ATTESTATIONS_DIR = join(".seam", "attestations");

export interface Attestation {
  /** GitHub login of the person who tested. */
  by: string;
  /** YYYY-MM-DD. */
  date: string;
  method: string;
  /** The contract revision that was tested. */
  contractRevision: number;
}

export type AttestationResult =
  { ok: true; attestation: Attestation } | { ok: false; errors: ValidationError[] };

const validateSchema = ajv.compile<Attestation>(attestationSchema);

/** Repo-relative path of the attestation for one manual requirement. */
export function attestationPath(contract: string, requirement: string): string {
  return join(ATTESTATIONS_DIR, contract, `${requirement}.json`);
}

export function validateAttestation(value: unknown): AttestationResult {
  if (!validateSchema(value)) {
    return { ok: false, errors: mergeErrors([], fromSchemaErrors(validateSchema.errors)) };
  }
  // The pattern admits 2026-13-45. A date has to be a real day.
  const day = new Date(`${value.date}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value.date) {
    return {
      ok: false,
      errors: [
        {
          code: "attestation/invalid-date",
          pointer: "/date",
          message: `"${value.date}" is not a date`,
        },
      ],
    };
  }
  return { ok: true, attestation: value };
}

/** Reads one attestation file. */
export function loadAttestation(path: string): AttestationResult {
  const json = readJson(path, "attestation");
  return json.ok ? validateAttestation(json.value) : json;
}

/** Every attestation file under root, as `{ contract, requirement, path }`, sorted. */
export function attestationFiles(
  root: string,
): { contract: string; requirement: string; path: string }[] {
  const directory = join(root, ATTESTATIONS_DIR);
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) =>
      readdirSync(join(directory, entry.name))
        .filter((name) => name.endsWith(".json"))
        .map((name) => ({
          contract: entry.name,
          requirement: name.slice(0, -".json".length),
          path: attestationPath(entry.name, name.slice(0, -".json".length)),
        })),
    )
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
