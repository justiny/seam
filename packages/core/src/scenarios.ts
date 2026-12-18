// The scenario list: where each check looks and in what state.

import scenariosSchema from "../../../schemas/scenarios.schema.json" with { type: "json" };
import {
  ajv,
  fromSchemaErrors,
  isRecord,
  mergeErrors,
  readJson,
  type ValidationError,
} from "./validation.ts";

/** Where a scenario lives on a target: `target + route + ?fixture=<name>`. */
export function scenarioUrl(target: string, scenario: Scenario): string {
  const url = new URL(`${target.replace(/\/+$/, "")}${scenario.route}`);
  url.searchParams.set("fixture", scenario.fixture);
  return url.href;
}

export interface Scenario {
  id: string;
  /** Path on the target. It may hold a query string, and the fixture name is added to it. */
  route: string;
  /** CSS selector for the component root. */
  locator: string;
  state: string;
  /** Fixture name, passed to the target as ?fixture=<name>. */
  fixture: string;
  /** Width by height in CSS pixels, such as "1280x800". */
  viewport: string;
  theme: "light" | "dark";
}

export type ScenariosResult =
  { ok: true; scenarios: Scenario[] } | { ok: false; errors: ValidationError[] };

const validateSchema = ajv.compile<Scenario[]>(scenariosSchema);

function duplicateIds(value: unknown): ValidationError[] {
  if (!Array.isArray(value)) return [];
  const firstSeen = new Map<string, number>();
  const errors: ValidationError[] = [];
  value.forEach((scenario: unknown, index) => {
    if (!isRecord(scenario) || typeof scenario.id !== "string") return;
    const first = firstSeen.get(scenario.id);
    if (first === undefined) {
      firstSeen.set(scenario.id, index);
      return;
    }
    errors.push({
      code: "scenarios/duplicate-id",
      pointer: `/${index}/id`,
      message: `scenario id "${scenario.id}" is already used at /${first}/id`,
    });
  });
  return errors;
}

/** Validates an already-parsed scenario list. */
export function validateScenarios(value: unknown): ScenariosResult {
  const schema = validateSchema(value) ? [] : fromSchemaErrors(validateSchema.errors);
  const errors = mergeErrors(duplicateIds(value), schema);
  if (errors.length > 0) return { ok: false, errors };
  if (validateSchema(value)) return { ok: true, scenarios: value };
  return {
    ok: false,
    errors: [{ code: "schema/unknown", pointer: "", message: "does not match the schema" }],
  };
}

/** Reads, parses and validates a scenario list file. */
export function loadScenarios(path: string): ScenariosResult {
  const json = readJson(path, "scenarios");
  return json.ok ? validateScenarios(json.value) : json;
}
