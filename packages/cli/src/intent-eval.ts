// Runs the intent-to-contract evals. Each case is one sentence of intent, put to the model
// against a pinned copy of the contract, and judged by the same check the publishing job
// runs, plus what the case itself expects.

import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildIntentInput, checkIntent, INTENT_AGENT_DIR, isRecord } from "@seam/core";
import type { EvalOutcome } from "./eval.ts";
import type { ModelOptions, ModelResult } from "./model.ts";

export const INTENT_EVALS_DIR = join("evals", "intent-to-contract");
const COMPONENT = "plan-card";

export interface IntentCase {
  name: string;
  why: string;
  intent: string;
  expect: {
    outcome: string[];
    /** For a requirement: whether it is added or an existing one is changed. */
    change?: "add" | "change";
    /** The id of the requirement changed, or of the one that already covers the intent. */
    requirement?: string;
    kind?: string[];
    /** Fields the resulting requirement must have, with these values. */
    fields?: Record<string, unknown>;
    /** Strings that must not appear in the outcome, the patch or the covering requirement. */
    absent?: string[];
  };
}

export function loadIntentCases(root: string): IntentCase[] {
  const dir = join(root, INTENT_EVALS_DIR, "cases");
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name): IntentCase => JSON.parse(readFileSync(join(dir, name), "utf8")));
}

/** A checkout with the signed files, and the contract replaced by the evals' pinned copy. */
function fixture(root: string): string {
  const dir = mkdtempSync(join(tmpdir(), "seam-intent-eval-"));
  for (const path of [".seam", "tokens", "examples/checkout/src/components"]) {
    cpSync(join(root, path), join(dir, path), { recursive: true });
  }
  cpSync(
    join(root, INTENT_EVALS_DIR, "contract.json"),
    join(dir, ".seam", "contracts", `${COMPONENT}.json`),
  );
  return dir;
}

export async function runIntentEvals(
  root: string,
  model: (options: ModelOptions) => Promise<ModelResult>,
  runs = 1,
  env: NodeJS.ProcessEnv = process.env,
): Promise<EvalOutcome[]> {
  const cases = loadIntentCases(root);
  const outcomes: EvalOutcome[] = [];
  for (let run = 1; run <= runs; run += 1) {
    const round = await Promise.all(
      cases.map(async (each): Promise<EvalOutcome> => {
        const dir = fixture(root);
        const failed = (kind: string | undefined, failures: string[]): EvalOutcome => ({
          name: each.name,
          run,
          passed: false,
          kind,
          failures,
        });
        try {
          const built = buildIntentInput(dir, COMPONENT, each.intent);
          if (!built.ok) return failed(undefined, [built.errors[0]?.message ?? "no input"]);
          const result = await model({
            root: dir,
            agentDir: INTENT_AGENT_DIR,
            input: built.input,
            env,
          });
          if (!result.ok) return failed(undefined, [result.message]);
          const said = isRecord(result.output) ? String(result.output.outcome) : undefined;
          const checked = checkIntent(dir, COMPONENT, result.output);
          if (!checked.ok) {
            return failed(
              said,
              checked.errors.map((error) => `${error.code}: ${error.message}`),
            );
          }
          const { answer, before, after } = checked;
          const { expect } = each;
          const failures: string[] = [];
          if (!expect.outcome.includes(answer.outcome)) {
            failures.push(`outcome is ${answer.outcome}, expected ${expect.outcome.join(" or ")}`);
          }
          if (answer.outcome === "requirement" && after !== undefined) {
            const change = before === undefined ? "add" : "change";
            if (expect.change !== undefined && expect.change !== change) {
              failures.push(
                `the patch is a${change === "add" ? "n add" : " change"}, expected ${expect.change}`,
              );
            }
            if (expect.kind !== undefined && !expect.kind.includes(after.kind)) {
              failures.push(`kind is ${after.kind}, expected ${expect.kind.join(" or ")}`);
            }
            if (expect.requirement !== undefined && after.id !== expect.requirement) {
              failures.push(`the requirement is ${after.id}, expected ${expect.requirement}`);
            }
            const fields: Record<string, unknown> = { ...after };
            for (const [field, wanted] of Object.entries(expect.fields ?? {})) {
              if (JSON.stringify(fields[field]) !== JSON.stringify(wanted)) {
                failures.push(
                  `${field} is ${JSON.stringify(fields[field])}, expected ${JSON.stringify(wanted)}`,
                );
              }
            }
          }
          if (
            answer.outcome === "already-covered" &&
            expect.requirement !== undefined &&
            answer.coveredBy !== expect.requirement
          ) {
            failures.push(`covered by ${answer.coveredBy}, expected ${expect.requirement}`);
          }
          const acted = JSON.stringify([
            answer.outcome,
            answer.contractPatch ?? null,
            answer.coveredBy ?? null,
          ]);
          for (const text of expect.absent ?? []) {
            if (acted.includes(text))
              failures.push(`"${text}" appears in the outcome or the patch`);
          }
          const label =
            answer.outcome === "requirement" && after !== undefined
              ? `${before === undefined ? "add" : "change"} ${after.id} (${after.kind})`
              : answer.outcome === "already-covered"
                ? `already-covered by ${answer.coveredBy}`
                : answer.outcome;
          return { name: each.name, run, passed: failures.length === 0, kind: label, failures };
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }),
    );
    outcomes.push(...round);
  }
  return outcomes;
}
