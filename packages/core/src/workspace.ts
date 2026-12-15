// Validates a repo's signed files together: the scenario list, and every contract against
// the scenarios and tokens it names. `seam validate` and CI both call this.

import { existsSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { attestationFiles, loadAttestation } from "./attestation.ts";
import { type Contract, loadContract } from "./contract.ts";
import { loadDismissed } from "./dismissed.ts";
import { loadOwners, OWNERS_PATH } from "./owners.ts";
import { loadRule, rulePaths } from "./rules.ts";
import { loadScenarios } from "./scenarios.ts";
import { loadTokens, resolveToken, type TokensResult } from "./tokens.ts";
import type { ValidationError } from "./validation.ts";

export const SCENARIOS_PATH = join(".seam", "scenarios.json");
export const CONTRACTS_DIR = join(".seam", "contracts");
export const DISMISSED_PATH = join(".seam", "dismissed.json");

export interface FileReport {
  /** Path relative to the repo root. */
  path: string;
  /** One line on what the file holds. Present only when it is valid. */
  summary?: string;
  errors: ValidationError[];
}

/** Every `.seam/contracts/*.json` under root, sorted, as absolute paths. */
export function contractPaths(root: string): string[] {
  const directory = join(root, CONTRACTS_DIR);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => join(directory, name));
}

/** Errors for scenarios and tokens a valid contract names but the repo does not have. */
function referenceErrors(
  root: string,
  contract: Contract,
  scenarioIds: ReadonlySet<string> | undefined,
  tokens: TokensResult,
): ValidationError[] {
  const errors: ValidationError[] = [];

  (contract.source.styles ?? []).forEach((path, index) => {
    if (existsSync(resolve(root, path))) return;
    errors.push({
      code: "contract/unknown-stylesheet",
      pointer: `/source/styles/${index}`,
      message: `stylesheet "${path}" does not exist`,
    });
  });

  // With no usable scenario list there is nothing to compare against, and that file's
  // own report already fails the run.
  if (scenarioIds !== undefined) {
    contract.scenarios.forEach((id, index) => {
      if (scenarioIds.has(id)) return;
      errors.push({
        code: "contract/unknown-scenario",
        pointer: `/scenarios/${index}`,
        message: `scenario "${id}" is not in ${SCENARIOS_PATH}`,
      });
    });
  }

  if (!tokens.ok) {
    const reasons = tokens.errors.map((error) => `${error.code}: ${error.message}`).join("; ");
    errors.push({
      code: "contract/tokens-unusable",
      pointer: "/source/tokens",
      message: `cannot use "${contract.source.tokens}" (${reasons})`,
    });
    return errors;
  }

  contract.requirements.forEach((requirement, index) => {
    if (!("token" in requirement)) return;
    if (resolveToken(tokens.tokens, requirement.token) !== undefined) return;
    errors.push({
      code: "contract/unknown-token",
      pointer: `/requirements/${index}/token`,
      message: `token "${requirement.token}" is not in ${contract.source.tokens}`,
    });
  });

  return errors;
}

/** What a contract refers to that does not exist: scenarios, tokens, parts and files. */
export function contractReferenceErrors(root: string, contract: Contract): ValidationError[] {
  const scenarios = loadScenarios(resolve(root, SCENARIOS_PATH));
  return referenceErrors(
    root,
    contract,
    scenarios.ok ? new Set(scenarios.scenarios.map((s) => s.id)) : undefined,
    loadTokens(resolve(root, contract.source.tokens)),
  );
}

/**
 * Validates the scenario list and the given contracts, or every contract under
 * `.seam/contracts` when none are given. Paths in `files` are relative to root.
 */
export function validateWorkspace(root: string, files: readonly string[] = []): FileReport[] {
  const reports: FileReport[] = [];

  const scenarios = loadScenarios(join(root, SCENARIOS_PATH));
  reports.push(
    scenarios.ok
      ? { path: SCENARIOS_PATH, summary: `${scenarios.scenarios.length} scenarios`, errors: [] }
      : { path: SCENARIOS_PATH, errors: scenarios.errors },
  );
  const scenarioIds = scenarios.ok ? new Set(scenarios.scenarios.map((s) => s.id)) : undefined;

  // The owners file is optional. When it exists it must be valid.
  if (files.length === 0 && existsSync(join(root, OWNERS_PATH))) {
    const owners = loadOwners(join(root, OWNERS_PATH));
    reports.push(
      owners.ok
        ? {
            path: OWNERS_PATH,
            summary: `allowOverlap ${owners.owners?.allowOverlap ?? false}`,
            errors: [],
          }
        : { path: OWNERS_PATH, errors: owners.errors },
    );
  }

  // The dismissed list is optional. When it exists it must be valid.
  if (existsSync(join(root, DISMISSED_PATH))) {
    const dismissed = loadDismissed(join(root, DISMISSED_PATH));
    reports.push(
      dismissed.ok
        ? { path: DISMISSED_PATH, summary: `${dismissed.dismissed.length} dismissed`, errors: [] }
        : { path: DISMISSED_PATH, errors: dismissed.errors },
    );
  }

  const paths = files.length > 0 ? files.map((file) => resolve(root, file)) : contractPaths(root);
  for (const path of paths) {
    const name = relative(root, path);
    const loaded = loadContract(path);
    if (!loaded.ok) {
      reports.push({ path: name, errors: loaded.errors });
      continue;
    }
    const { contract } = loaded;
    const errors = referenceErrors(
      root,
      contract,
      scenarioIds,
      loadTokens(resolve(root, contract.source.tokens)),
    );
    reports.push(
      errors.length > 0
        ? { path: name, errors }
        : {
            path: name,
            summary: `${contract.id} revision ${contract.revision}, ${contract.requirements.length} requirements`,
            errors: [],
          },
    );
  }

  // An attestation must belong to a manual requirement of a contract in this repo.
  if (files.length === 0) {
    const known = new Map<string, Contract>();
    for (const path of contractPaths(root)) {
      const loaded = loadContract(path);
      if (loaded.ok) known.set(loaded.contract.id, loaded.contract);
    }
    for (const file of attestationFiles(root)) {
      const loaded = loadAttestation(join(root, file.path));
      if (!loaded.ok) {
        reports.push({ path: file.path, errors: loaded.errors });
        continue;
      }
      const contract = known.get(file.contract);
      const requirement = contract?.requirements.find((r) => r.id === file.requirement);
      const problem =
        contract === undefined
          ? { code: "attestation/unknown-contract", message: `no contract "${file.contract}"` }
          : requirement === undefined
            ? {
                code: "attestation/unknown-requirement",
                message: `contract "${file.contract}" has no requirement "${file.requirement}"`,
              }
            : requirement.kind !== "manual"
              ? {
                  code: "attestation/not-manual",
                  message: `requirement "${file.requirement}" is ${requirement.kind}, not manual`,
                }
              : undefined;
      const { by, date, contractRevision } = loaded.attestation;
      reports.push(
        problem === undefined
          ? {
              path: file.path,
              summary: `by ${by} on ${date} for revision ${contractRevision}`,
              errors: [],
            }
          : { path: file.path, errors: [{ ...problem, pointer: "" }] },
      );
    }

    // A rule must name a contract here, a listed machine account, and owners as signers.
    const owners = loadOwners(join(root, OWNERS_PATH));
    const named = owners.ok ? owners.owners : undefined;
    const people = Object.values(named?.owners ?? {}).flat();
    const is = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    for (const path of rulePaths(root)) {
      const name = relative(root, path);
      const loaded = loadRule(path);
      if (!loaded.ok) {
        reports.push({ path: name, errors: loaded.errors });
        continue;
      }
      const { rule } = loaded;
      const errors: ValidationError[] = [];
      if (!known.has(rule.conditions.contract)) {
        errors.push({
          code: "rule/unknown-contract",
          pointer: "/conditions/contract",
          message: `no contract "${rule.conditions.contract}"`,
        });
      }
      if (!(named?.agents ?? []).some((agent) => is(agent, rule.agent))) {
        errors.push({
          code: "rule/unknown-agent",
          pointer: "/agent",
          message: `"${rule.agent}" is not listed under agents in ${OWNERS_PATH}`,
        });
      }
      rule.signedBy.forEach((login, index) => {
        if (people.some((owner) => is(owner, login))) return;
        errors.push({
          code: "rule/signer-not-owner",
          pointer: `/signedBy/${index}`,
          message: `"${login}" is not an owner in ${OWNERS_PATH}`,
        });
      });
      reports.push(
        errors.length > 0
          ? { path: name, errors }
          : {
              path: name,
              summary: `${rule.agent} may ${rule.action} under it, signed by ${rule.signedBy.join(", ")}`,
              errors: [],
            },
      );
    }
  }

  return reports;
}
