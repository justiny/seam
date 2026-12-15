// The model step's two script halves. `buildDraftInput` collects what the model reads about
// one finding. `checkDraft` judges what the model wrote before anything acts on it. Neither
// runs a model, and the model never runs these (INV-1, INV-4).

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type Bundle, loadBundle, type Observation } from "./bundle.ts";
import type { Contract } from "./contract.ts";
import { bundlePath, DB_FILE } from "./index-db.ts";
import { type PatchOperation, validatePatch } from "./patch.ts";
import { checkProposal, type Proposal } from "./proposal.ts";
import { readLocalFindings } from "./state.ts";
import { loadTokens, resolveToken, tokenNames } from "./tokens.ts";
import { ajv, fromSchemaErrors, isRecord, readJson, type ValidationError } from "./validation.ts";

export const AGENT_DIR = join(".seam", "agents", "draft-proposal");

export type DraftKind = "fix-code" | "change-contract" | "exception" | "measurement-error";

/** What the model returns. The schema in the agent's folder is the authority on its shape. */
export interface Draft {
  findingKey: string;
  baseRevision: number;
  kind: DraftKind;
  summary: string;
  rationale: string;
  evidenceRefs: string[];
  confidence: number;
  contractPatch?: PatchOperation[];
}

/** An observation with the name the model cites it by: `<run>#<requirement>/<scenario>/<check>`. */
export type CitedObservation = Observation & { ref: string; run: string };

/** Everything the model reads. All of it is data that scripts collected. */
export interface DraftInput {
  finding: {
    key: string;
    state: string;
    requirement: string;
    scenario: string;
    check: string;
    expected: string;
    observed: string;
    firstFailedRun: string;
    lastFailedRun: string;
    build: string;
  };
  contract: Contract & { requirementIndex: number };
  observations: CitedObservation[];
  evidence: { name: string; excerpt?: string } | null;
  /** Every token the contract's tokens file defines, by dotted name. */
  tokens: Record<string, string> | null;
  /** The build's commit message and, when that commit merged others, their messages. */
  commit: { sha: string; message: string; merged: string[] } | null;
}

export type DraftInputResult =
  { ok: true; input: DraftInput } | { ok: false; errors: ValidationError[] };

const refOf = (run: string, observation: Observation) =>
  `${run}#${observation.requirement}/${observation.scenario}/${observation.check}`;

const refuse = (code: string, message: string, pointer = ""): ValidationError => ({
  code,
  pointer,
  message,
});

function bundleFor(root: string, run: string): Bundle | undefined {
  const path = bundlePath(resolve(root, DB_FILE), run);
  const loaded = path === undefined ? undefined : loadBundle(path);
  return loaded?.ok === true ? loaded.bundle : undefined;
}

/** A few lines around `file:line`, when the evidence names a line in a file of the checkout. */
function excerpt(root: string, evidence: string): string | undefined {
  const match = /^(.+):(\d+)$/.exec(evidence);
  if (match?.[1] === undefined) return undefined;
  const path = resolve(root, match[1]);
  // The file must be inside the checkout. Evidence is a string a scan wrote.
  if (!path.startsWith(`${resolve(root)}/`) || !existsSync(path)) return undefined;
  const line = Number(match[2]);
  const lines = readFileSync(path, "utf8").split("\n");
  return lines
    .slice(Math.max(0, line - 4), line + 3)
    .map((text, index) => `${Math.max(1, line - 3) + index}: ${text}`)
    .join("\n");
}

/** The finding, its contract and its requirement, when the finding is open in the local index. */
export function openFinding(root: string, findingKey: string) {
  const read = readLocalFindings(root);
  if (!read.ok) return { ok: false as const, errors: read.errors };
  const finding = read.state.findings.find((each) => each.key === findingKey);
  if (finding === undefined) {
    return {
      ok: false as const,
      errors: [refuse("draft/unknown-finding", `no finding "${findingKey}"`)],
    };
  }
  // Publishing separately checks GitHub for an existing pull request.
  if (finding.state !== "open") {
    return {
      ok: false as const,
      errors: [refuse("draft/not-open", `finding "${findingKey}" is ${finding.state}, not open`)],
    };
  }
  const contract = read.state.contracts.find((each) => each.id === finding.contract);
  const requirementIndex =
    contract?.requirements.findIndex((each) => each.id === finding.requirement) ?? -1;
  if (contract === undefined || requirementIndex < 0) {
    return {
      ok: false as const,
      errors: [
        refuse(
          "draft/unknown-requirement",
          `the contract in the checkout has no requirement "${finding.requirement}"`,
        ),
      ],
    };
  }

  return { ok: true, finding, contract, requirementIndex } as const;
}

/**
 * Collects the model's input for one finding: the finding, its contract, the observations of
 * that requirement from the run that last failed and from the latest run, the evidence the
 * check pointed at, the tokens file's names and values, and the commit messages when the caller
 * has them: the build's own first, then those of any commits it merged.
 */
export async function buildDraftInput(
  root: string,
  findingKey: string,
  commitMessages?: (sha: string) => string[] | undefined,
): Promise<DraftInputResult> {
  const current = openFinding(root, findingKey);
  if (!current.ok) return current;
  const { finding, contract, requirementIndex } = current;

  const observations: CitedObservation[] = [];
  for (const run of new Set([finding.failed.run, finding.latest.run])) {
    for (const observation of bundleFor(root, run)?.observations ?? []) {
      if (
        observation.contract === finding.contract &&
        observation.requirement === finding.requirement
      ) {
        observations.push({ ...observation, run, ref: refOf(run, observation) });
      }
    }
  }
  const name = finding.failed.evidence;
  const text = name === undefined ? undefined : excerpt(root, name);
  const [message, ...merged] = commitMessages?.(finding.failed.build) ?? [];
  const loaded = loadTokens(join(root, contract.source.tokens));
  const tokens = loaded.ok
    ? Object.fromEntries(
        tokenNames(loaded.tokens).map((token) => [
          token,
          resolveToken(loaded.tokens, token)?.value ?? "",
        ]),
      )
    : null;

  return {
    ok: true,
    input: {
      finding: {
        key: finding.key,
        state: finding.state,
        requirement: finding.requirement,
        scenario: finding.scenario,
        check: finding.check,
        expected: finding.failed.expected,
        observed: finding.failed.observed,
        firstFailedRun: finding.firstFailedRun,
        lastFailedRun: finding.failed.run,
        build: finding.failed.build,
      },
      contract: { ...contract, requirementIndex },
      observations,
      evidence:
        name === undefined ? null : { name, ...(text === undefined ? {} : { excerpt: text }) },
      tokens,
      commit: message === undefined ? null : { sha: finding.failed.build, message, merged },
    },
  };
}

export type DraftResult =
  | { ok: true; draft: Draft; proposal: Proposal | undefined }
  | { ok: false; errors: ValidationError[] };

/** Which contract paths a patch of this kind may write. `test` reads, so it may go anywhere. */
function patchErrors(
  draft: Draft,
  contract: Contract,
  requirement: string,
  scenario: string,
): ValidationError[] {
  const index = contract.requirements.findIndex((each) => each.id === requirement);
  const patch = draft.contractPatch ?? [];
  const errors: ValidationError[] = [];
  const outside = (at: number, path: string) =>
    errors.push(
      refuse(
        "draft/patch-out-of-bounds",
        `the patch may change only requirement "${requirement}" and the revision, not ${path}`,
        `/contractPatch/${at}/path`,
      ),
    );

  if (draft.kind === "change-contract") {
    const [first] = patch;
    if (
      first?.op !== "test" ||
      first.path !== `/requirements/${index}/id` ||
      first.value !== requirement
    ) {
      errors.push(
        refuse(
          "draft/patch-unguarded",
          `the patch must start by testing that /requirements/${index}/id is "${requirement}"`,
          "/contractPatch/0",
        ),
      );
    }
  }
  if (draft.kind === "exception") {
    const writes = patch.filter((op) => op.op !== "test" && op.path !== "/revision");
    if (writes.length !== 1)
      return [
        refuse(
          "draft/exception-count",
          "an exception draft must add exactly one exception",
          "/contractPatch",
        ),
      ];
  }
  for (const [at, operation] of patch.entries()) {
    if (operation.op === "test" || operation.path === "/revision") continue;
    if (draft.kind === "change-contract") {
      const field = operation.path.startsWith(`/requirements/${index}/`)
        ? operation.path.slice(`/requirements/${index}/`.length)
        : undefined;
      if (field === undefined || field === "" || field === "id" || field === "kind") {
        outside(at, operation.path);
      }
      continue;
    }
    // An exception: one entry added, for this requirement and this scenario.
    const value =
      contract.exceptions === undefined &&
      operation.path === "/exceptions" &&
      Array.isArray(operation.value)
        ? operation.value.length === 1
          ? operation.value[0]
          : undefined
        : operation.path === "/exceptions/-"
          ? operation.value
          : undefined;
    if (
      operation.op !== "add" ||
      !isRecord(value) ||
      value.requirement !== requirement ||
      value.scenario !== scenario
    ) {
      outside(at, operation.path);
    }
  }
  return errors;
}

/**
 * Judges a model's draft for one finding. It must match the schema, name the finding it was
 * asked about, be written against the current revision, cite only observations that exist in
 * a bundle, and carry a patch only where its kind has one, touching only that requirement.
 * A patch is then checked like any person's proposal.
 */
export function checkDraft(root: string, findingKey: string, value: unknown): DraftResult {
  const schema = readJson(resolve(root, AGENT_DIR, "output.schema.json"), "draft");
  if (!schema.ok) return schema;
  if (!isRecord(schema.value)) {
    return { ok: false, errors: [refuse("draft/no-schema", "the output schema is not an object")] };
  }
  // The schema is a signed file, compiled each time so a signed change takes effect.
  const { $id: _, ...anonymous } = schema.value;
  const validate = ajv.compile<Draft>(anonymous);
  if (!validate(value)) return { ok: false, errors: fromSchemaErrors(validate.errors) };
  const draft = value;
  const errors: ValidationError[] = [];

  if (draft.findingKey !== findingKey) {
    errors.push(
      refuse(
        "draft/wrong-finding",
        `the draft is about "${draft.findingKey}", not "${findingKey}"`,
        "/findingKey",
      ),
    );
  }
  if (draft.confidence < 0 || draft.confidence > 1) {
    errors.push(refuse("draft/confidence", "confidence is a number from 0 to 1", "/confidence"));
  }
  if (draft.summary.trim() === "" || draft.rationale.trim() === "") {
    errors.push(refuse("draft/empty-text", "the summary and the rationale must say something"));
  }

  const current = openFinding(root, findingKey);
  if (!current.ok) return current;
  const { contract, finding } = current;
  const { contract: contractId, requirement, scenario } = finding;
  if (draft.baseRevision !== contract.revision) {
    errors.push(
      refuse(
        "draft/stale-base",
        `the draft was written against revision ${draft.baseRevision}, but the contract is at revision ${contract.revision}`,
        "/baseRevision",
      ),
    );
  }

  // Every reference must be an observation a script recorded, in a bundle that is on disk.
  if (draft.evidenceRefs.length === 0) {
    errors.push(refuse("draft/no-evidence", "a draft names its evidence", "/evidenceRefs"));
  }
  let citesFailure = false;
  for (const [at, ref] of draft.evidenceRefs.entries()) {
    const [run, rest] = ref.split("#");
    const bundle = run === undefined || rest === undefined ? undefined : bundleFor(root, run);
    const found = bundle?.observations.find(
      (observation) =>
        observation.contract === contractId && refOf(bundle.run, observation) === ref,
    );
    if (found === undefined) {
      errors.push(
        refuse(
          "draft/unknown-evidence",
          `"${ref}" is not an observation in any bundle`,
          `/evidenceRefs/${at}`,
        ),
      );
    } else if (
      run === finding.failed.run &&
      found.outcome === "fail" &&
      found.requirement === requirement &&
      found.scenario === scenario &&
      found.check === finding.check
    ) {
      citesFailure = true;
    }
  }
  if (!citesFailure) {
    errors.push(
      refuse(
        "draft/evidence-misses-finding",
        "the evidence must include the latest failing observation of this finding",
        "/evidenceRefs",
      ),
    );
  }

  const patched = draft.kind === "change-contract" || draft.kind === "exception";
  if (!patched) {
    if (draft.contractPatch !== undefined) {
      errors.push(
        refuse(
          "draft/unexpected-patch",
          `a ${draft.kind} draft changes no contract, so it carries no patch`,
          "/contractPatch",
        ),
      );
    }
    return errors.length > 0 ? { ok: false, errors } : { ok: true, draft, proposal: undefined };
  }
  const patch = validatePatch(draft.contractPatch);
  if (draft.contractPatch === undefined || !patch.ok) {
    errors.push(
      refuse("draft/no-patch", `a ${draft.kind} draft carries a contract patch`, "/contractPatch"),
      ...(patch.ok || draft.contractPatch === undefined ? [] : patch.errors),
    );
    return { ok: false, errors };
  }
  errors.push(...patchErrors(draft, contract, requirement, scenario));
  if (errors.length > 0) return { ok: false, errors };

  const proposal = checkProposal(root, {
    contract: contractId,
    baseRevision: draft.baseRevision,
    reason: draft.summary,
    patch: patch.patch,
  });
  if (!proposal.ok) return proposal;
  if (
    draft.kind === "change-contract" &&
    isDeepStrictEqual(contract.requirements, proposal.contract.requirements)
  ) {
    return {
      ok: false,
      errors: [
        refuse("draft/patch-empty", "the patch leaves the requirement unchanged", "/contractPatch"),
      ],
    };
  }
  return { ok: true, draft, proposal: proposal.proposal };
}

/**
 * The pull request's description. It says plainly that the text is an agent's read, then
 * lists each piece of evidence with what a script recorded, linked when the repo is known.
 */
export function draftBody(
  root: string,
  draft: Draft,
  repo?: { owner: string; repo: string },
): string {
  const lines = [
    "> **This is an agent's read, not a measurement and not a decision.** A script recorded the observations below. A model drafted the text. Owners decide by signing or declining.",
    "",
    `**Kind:** ${draft.kind} · **Confidence:** ${draft.confidence} · **Base revision:** ${draft.baseRevision}`,
    "",
    "## Summary",
    "",
    draft.summary,
    "",
    "## Rationale",
    "",
    draft.rationale,
    "",
    "## Evidence",
    "",
  ];
  for (const ref of draft.evidenceRefs) {
    const [run = "", rest = ""] = ref.split("#");
    const bundle = bundleFor(root, run);
    const observation = bundle?.observations.find((each) => refOf(run, each) === ref);
    const day = `${run.slice(0, 4)}/${run.slice(4, 6)}/${run.slice(6, 8)}`;
    const where =
      repo === undefined
        ? `\`${run}\``
        : `[\`${run}\`](https://github.com/${repo.owner}/${repo.repo}/blob/seam-bundles/seam-bundles/${day}/${run}.json)`;
    lines.push(
      `- \`${rest}\` in scan ${where}: expected \`${observation?.expected ?? "?"}\`, observed \`${observation?.observed ?? "?"}\` (${observation?.outcome ?? "?"})`,
    );
  }
  return lines.join("\n");
}
