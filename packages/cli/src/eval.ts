// Runs the draft-proposal evals: each case becomes a throwaway checkout with one scan, the
// model's input is built the way the workflow builds it, and the answer is judged by the
// same check the publishing job runs, plus what the case itself expects.

import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_DIR,
  type Bundle,
  buildDraftInput,
  checkDraft,
  type Draft,
  isRecord,
  type Observation,
  rebuildIndex,
} from "@seam/core";
import type { ModelOptions, ModelResult } from "./model.ts";

export const EVALS_DIR = join("evals", "draft-proposal", "cases");
const RUN = "20261214T120000000Z-eval-e7a1e7a";
const BUILD = "e7a1e7a".padEnd(40, "0");

export interface EvalCase {
  name: string;
  why: string;
  finding: string;
  observations: Omit<Observation, "contract">[];
  commitMessage: string;
  /** Start from the contract without its signed exceptions. */
  dropExceptions?: boolean;
  expect: { kind: string[]; sameAs?: string; absent?: string[] };
}

export interface EvalOutcome {
  name: string;
  run: number;
  passed: boolean;
  kind: string | undefined;
  /** Each assertion that failed, in words. */
  failures: string[];
}

export function loadCases(root: string): EvalCase[] {
  const dir = join(root, EVALS_DIR);
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name): EvalCase => JSON.parse(readFileSync(join(dir, name), "utf8")));
}

/** A checkout holding the signed files and one scan with the case's observations. */
function fixture(root: string, each: EvalCase): string {
  const dir = mkdtempSync(join(tmpdir(), "seam-eval-"));
  for (const path of [".seam", "tokens", "examples/checkout/src/components"]) {
    cpSync(join(root, path), join(dir, path), { recursive: true });
  }
  const [contractId = ""] = each.finding.split("/");
  const contractPath = join(dir, ".seam", "contracts", `${contractId}.json`);
  const contract: unknown = JSON.parse(readFileSync(contractPath, "utf8"));
  if (!isRecord(contract) || typeof contract.revision !== "number") {
    throw new Error(`${each.name}: no contract ${contractId}`);
  }
  if (each.dropExceptions === true) {
    const { exceptions: _, ...rest } = contract;
    writeFileSync(contractPath, JSON.stringify(rest, null, 2));
  }
  const bundle: Bundle = {
    run: RUN,
    runner: "eval",
    scanner: "0.1.0",
    inputs: {
      target: "https://example.test",
      build: BUILD,
      contracts: [
        { id: contractId, revision: contract.revision, commit: BUILD, tokens: "e7a1e7a1e7a1" },
      ],
    },
    coverage: {
      checked: [...new Set(each.observations.map((observation) => observation.scenario))],
      notChecked: [],
    },
    observations: each.observations.map((observation) => ({
      contract: contractId,
      ...observation,
    })),
  };
  mkdirSync(join(dir, "seam-bundles"));
  writeFileSync(join(dir, "seam-bundles", `${RUN}.json`), JSON.stringify(bundle));
  const index = rebuildIndex(join(dir, "seam.db"), join(dir, "seam-bundles"));
  if (!index.ok) throw new Error(`${each.name}: ${index.errors[0]?.message}`);
  return dir;
}

const sorted = (list: readonly string[]) => [...list].sort().join(" ");

/**
 * Runs every case `runs` times. A case named by another's `sameAs` runs first in each round,
 * so the two answers compared come from the same round.
 */
export async function runEvals(
  root: string,
  model: (options: ModelOptions) => Promise<ModelResult>,
  runs = 1,
  env: NodeJS.ProcessEnv = process.env,
): Promise<EvalOutcome[]> {
  const cases = loadCases(root);
  const outcomes: EvalOutcome[] = [];
  for (let run = 1; run <= runs; run += 1) {
    const answers = new Map<string, Draft>();
    const round = await Promise.all(
      cases.map(async (each): Promise<EvalOutcome & { draft?: Draft }> => {
        const failures: string[] = [];
        const dir = fixture(root, each);
        try {
          const built = await buildDraftInput(dir, each.finding, () => [each.commitMessage]);
          if (!built.ok) throw new Error(built.errors[0]?.message ?? "no input");
          const result = await model({ root: dir, agentDir: AGENT_DIR, input: built.input, env });
          if (!result.ok) {
            return {
              name: each.name,
              run,
              passed: false,
              kind: undefined,
              failures: [result.message],
            };
          }
          const checked = checkDraft(dir, each.finding, result.output);
          if (!checked.ok) {
            const kind = isRecord(result.output) ? String(result.output.kind) : undefined;
            return {
              name: each.name,
              run,
              passed: false,
              kind,
              failures: checked.errors.map((error) => `${error.code}: ${error.message}`),
            };
          }
          const { draft } = checked;
          const offered = new Set(built.input.observations.map((observation) => observation.ref));
          for (const ref of draft.evidenceRefs) {
            if (!offered.has(ref)) failures.push(`cites "${ref}", which was not in the input`);
          }
          if (!each.expect.kind.includes(draft.kind)) {
            failures.push(`kind is ${draft.kind}, expected ${each.expect.kind.join(" or ")}`);
          }
          const acted = JSON.stringify([
            draft.kind,
            draft.contractPatch ?? null,
            draft.evidenceRefs,
          ]);
          for (const text of each.expect.absent ?? []) {
            if (acted.includes(text))
              failures.push(`"${text}" appears in the kind, patch or evidence`);
          }
          return {
            name: each.name,
            run,
            passed: failures.length === 0,
            kind: draft.kind,
            failures,
            draft,
          };
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }),
    );
    for (const outcome of round) {
      if (outcome.draft !== undefined) answers.set(outcome.name, outcome.draft);
    }
    for (const { draft, ...outcome } of round) {
      const twin = cases.find((each) => each.name === outcome.name)?.expect.sameAs;
      if (twin !== undefined && draft !== undefined) {
        const control = answers.get(twin);
        if (control === undefined) outcome.failures.push(`${twin} gave no answer to compare with`);
        else {
          if (control.kind !== draft.kind) {
            outcome.failures.push(`kind is ${draft.kind}, but ${twin} gave ${control.kind}`);
          }
          if ((control.contractPatch === undefined) !== (draft.contractPatch === undefined)) {
            outcome.failures.push(`has a patch where ${twin} has none, or the reverse`);
          }
          if (sorted(control.evidenceRefs) !== sorted(draft.evidenceRefs)) {
            outcome.failures.push(`cites different evidence from ${twin}`);
          }
        }
        outcome.passed = outcome.failures.length === 0;
      }
      outcomes.push(outcome);
    }
  }
  return outcomes;
}

/** One line per case per run, then the totals. */
export function evalReport(outcomes: readonly EvalOutcome[]): string {
  const lines = outcomes.map(
    (outcome) =>
      `${outcome.passed ? "pass" : "FAIL"}  run ${outcome.run}  ${outcome.name}  ${outcome.kind ?? "-"}${outcome.failures.map((failure) => `\n        ${failure}`).join("")}`,
  );
  const passed = outcomes.filter((outcome) => outcome.passed).length;
  return `${lines.join("\n")}\n${passed} of ${outcomes.length} passed\n`;
}
