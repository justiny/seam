// The one scan bundle format (INV-8). Every runner writes it and every reader loads it here.

import bundleSchema from "../../../schemas/bundle.schema.json" with { type: "json" };
import {
  ajv,
  fromSchemaErrors,
  mergeErrors,
  readJson,
  type ValidationError,
} from "./validation.ts";

export interface BundleContract {
  id: string;
  revision: number;
  /** Commit of the checkout the contract was read from. */
  commit: string;
  /** Revision of the tokens file the contract names. */
  tokens: string;
}

export interface NotChecked {
  scenario: string;
  reason: string;
}

export interface Observation {
  contract: string;
  requirement: string;
  scenario: string;
  check: string;
  expected: string;
  observed: string;
  outcome: "pass" | "fail" | "needs-person";
  evidence?: string;
}

export interface Bundle {
  /** `<UTC time>-<runner>-<short build sha>`. Also the file name. */
  run: string;
  runner: string;
  scanner: string;
  inputs: {
    target: string;
    /** Commit SHA the target reported at /seam-build.json. */
    build: string;
    contracts: BundleContract[];
  };
  /** Set when the default branch held a newer contract than the scanned build. */
  rollout?: "pending";
  coverage: {
    checked: string[];
    notChecked: NotChecked[];
  };
  observations: Observation[];
}

export type BundleResult = { ok: true; bundle: Bundle } | { ok: false; errors: ValidationError[] };

const validateSchema = ajv.compile<Bundle>(bundleSchema);

/** INV-6: a scenario is either checked or not checked, never both and never twice. */
function coverageErrors(bundle: Bundle): ValidationError[] {
  const errors: ValidationError[] = [];
  const seen = new Set(bundle.coverage.checked);
  bundle.coverage.notChecked.forEach(({ scenario }, index) => {
    if (seen.has(scenario)) {
      errors.push({
        code: "bundle/scenario-listed-twice",
        pointer: `/coverage/notChecked/${index}/scenario`,
        message: `scenario "${scenario}" is already listed in coverage`,
      });
    }
    seen.add(scenario);
  });
  const checked = new Set(bundle.coverage.checked);
  bundle.observations.forEach(({ scenario }, index) => {
    if (checked.has(scenario)) return;
    errors.push({
      code: "bundle/observation-outside-coverage",
      pointer: `/observations/${index}/scenario`,
      message: `scenario "${scenario}" has an observation but is not listed as checked`,
    });
  });
  return errors;
}

/** INV-5: an observation's contract is one the run recorded, so its revision is known. */
function contractErrors(bundle: Bundle): ValidationError[] {
  const recorded = new Set(bundle.inputs.contracts.map((contract) => contract.id));
  const errors: ValidationError[] = [];
  bundle.observations.forEach(({ contract }, index) => {
    if (recorded.has(contract)) return;
    errors.push({
      code: "bundle/observation-without-contract",
      pointer: `/observations/${index}/contract`,
      message: `contract "${contract}" has an observation but is not listed in inputs.contracts`,
    });
  });
  return errors;
}

/** Validates an already-parsed bundle. */
export function validateBundle(value: unknown): BundleResult {
  if (!validateSchema(value)) {
    return { ok: false, errors: mergeErrors([], fromSchemaErrors(validateSchema.errors)) };
  }
  const errors = mergeErrors(coverageErrors(value), contractErrors(value));
  return errors.length > 0 ? { ok: false, errors } : { ok: true, bundle: value };
}

/** Reads, parses and validates a bundle file. */
export function loadBundle(path: string): BundleResult {
  const json = readJson(path, "bundle");
  return json.ok ? validateBundle(json.value) : json;
}

/**
 * Builds a run id: `<UTC time>-<runner>-<short build sha>`, such as
 * `20261213T224510123Z-local-4cee979`. The time has no punctuation so the id is a safe file name.
 */
/** When a run started, as an ISO time, read back from its run id. */
export function runTime(run: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z-/.exec(run);
  if (m === null) throw new Error(`"${run}" is not a run id`);
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.${m[7]}Z`;
}

export function runId(time: Date, runner: string, build: string): string {
  const stamp = time.toISOString().replace(/[-:.]/g, "");
  return `${stamp}-${runner}-${build.slice(0, 7)}`;
}
