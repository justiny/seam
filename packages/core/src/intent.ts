// Intent to contract: a person writes what should hold in a sentence, a model proposes one
// checkable requirement, and a script judges the proposal before anything acts on it. Like
// `draft.ts`, nothing here runs a model, and the model never runs any of this (INV-1, INV-4).

import { join, resolve } from "node:path";
import contractSchema from "../../../schemas/contract.schema.json" with { type: "json" };
import { type AssertionKind, type Contract, loadContract, type Requirement } from "./contract.ts";
import { applyPatch, type PatchOperation, validatePatch } from "./patch.ts";
import { checkProposal, type Proposal } from "./proposal.ts";
import { loadScenarios, type Scenario } from "./scenarios.ts";
import { loadTokens, resolveToken, tokenNames } from "./tokens.ts";
import { ajv, fromSchemaErrors, isRecord, readJson, type ValidationError } from "./validation.ts";
import { CONTRACTS_DIR, SCENARIOS_PATH } from "./workspace.ts";

export const INTENT_AGENT_DIR = join(".seam", "agents", "intent-to-contract");

/**
 * The kinds a model may propose. `manual` is left out on purpose: any sentence can be turned
 * into a hand test, so allowing it would make every intent "expressible" while checking
 * nothing. A hand test is a person's promise to look, and a person writes it.
 */
export const INTENT_KINDS: readonly AssertionKind[] = [
  "token-binding",
  "style-equals-token",
  "min-size",
  "max-count",
  "largest-text",
  "accessible-name",
  "axe",
];

export type IntentOutcome = "requirement" | "already-covered" | "no-kind-fits";

/** What the model returns. The schema in the agent's folder is the authority on its shape. */
export interface IntentAnswer {
  component: string;
  baseRevision: number;
  outcome: IntentOutcome;
  /** In plain words, what would be checked, or why nothing can be. */
  restatement: string;
  rationale: string;
  /** For `already-covered`: the requirement that already holds this intent. */
  coveredBy?: string;
  contractPatch?: PatchOperation[];
}

/** One assertion kind as the contract schema defines it: its fields and which are required. */
export interface KindShape {
  kind: AssertionKind;
  required: string[];
  fields: Record<string, unknown>;
}

/** Everything the model reads. The intent is a person's sentence; the rest scripts collected. */
export interface IntentInput {
  intent: string;
  contract: Contract;
  /** The scenarios this contract lists. Every requirement is checked in each of them. */
  scenarios: Scenario[];
  /** The parts a requirement can name, from the contract's source. */
  parts: string[];
  kinds: KindShape[];
  tokens: Record<string, string> | null;
}

export type IntentInputResult =
  { ok: true; input: IntentInput } | { ok: false; errors: ValidationError[] };

const refuse = (code: string, message: string, pointer = ""): ValidationError => ({
  code,
  pointer,
  message,
});

const COMPONENT = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The fields each kind takes, read from the contract schema so the two cannot drift apart. */
export function kindShapes(): KindShape[] {
  const defs: Record<string, unknown> = contractSchema.$defs;
  const requirement = defs.requirement;
  const branches =
    isRecord(requirement) && Array.isArray(requirement.allOf) ? requirement.allOf : [];
  const shapes: KindShape[] = [];
  for (const branch of branches) {
    if (!isRecord(branch) || !isRecord(branch.if) || !isRecord(branch.then)) continue;
    const properties = branch.if.properties;
    const named = isRecord(properties) && isRecord(properties.kind) ? properties.kind.const : "";
    const kind = INTENT_KINDS.find((each) => each === named);
    if (kind === undefined) continue;
    const ref = branch.then.$ref;
    const then = typeof ref === "string" ? defs[ref.slice("#/$defs/".length)] : branch.then;
    if (!isRecord(then)) continue;
    const fields = isRecord(then.properties) ? { ...then.properties } : {};
    delete fields.id;
    delete fields.kind;
    // Which owner group a requirement speaks to is for a person to say (ADR 0066).
    delete fields.concern;
    shapes.push({
      kind,
      required: Array.isArray(then.required) ? then.required.map(String) : [],
      fields,
    });
  }
  return shapes;
}

function contractFor(root: string, component: string): Contract | undefined {
  if (!COMPONENT.test(component)) return undefined;
  const loaded = loadContract(resolve(root, CONTRACTS_DIR, `${component}.json`));
  return loaded.ok ? loaded.contract : undefined;
}

function requirementParts(requirement: Requirement): string[] {
  if (requirement.kind === "largest-text") return [requirement.part, ...requirement.than];
  return "part" in requirement ? [requirement.part] : [];
}

/**
 * The part names the contract already uses: those its source maps to selectors, and those its
 * requirements name. A part no requirement has named yet is not known here.
 */
function partNames(contract: Contract): string[] {
  const named = new Set(Object.keys(contract.source.parts ?? {}));
  for (const requirement of contract.requirements) {
    for (const part of requirementParts(requirement)) named.add(part);
  }
  return [...named].sort();
}

/** Collects the model's input for one sentence of intent about one component. */
export function buildIntentInput(
  root: string,
  component: string,
  intent: string,
): IntentInputResult {
  const sentence = intent.trim();
  if (sentence === "") {
    return { ok: false, errors: [refuse("intent/empty", "an intent says what should hold")] };
  }
  if (sentence.length > 500) {
    return {
      ok: false,
      errors: [refuse("intent/too-long", "an intent is one sentence, at most 500 characters")],
    };
  }
  const contract = contractFor(root, component);
  if (contract === undefined) {
    return {
      ok: false,
      errors: [refuse("intent/unknown-contract", `no valid contract "${component}"`)],
    };
  }
  const listed = loadScenarios(resolve(root, SCENARIOS_PATH));
  const scenarios = listed.ok
    ? listed.scenarios.filter((scenario) => contract.scenarios.includes(scenario.id))
    : [];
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
      intent: sentence,
      contract,
      scenarios,
      parts: partNames(contract),
      kinds: kindShapes(),
      tokens,
    },
  };
}

export type IntentResult =
  | {
      ok: true;
      answer: IntentAnswer;
      /** Undefined when the answer proposes nothing. */
      proposal: Proposal | undefined;
      /** The requirement as it stands today, when the patch changes one. */
      before: Requirement | undefined;
      /** The requirement the patch adds or leaves in place of `before`. */
      after: Requirement | undefined;
    }
  | { ok: false; errors: ValidationError[] };

/**
 * A patch may do one of two things besides raising the revision: append one requirement, or
 * change fields of one existing requirement after testing its id. `test` reads, so it may go
 * anywhere. Returns the index of the requirement touched, or the errors.
 */
function patchTarget(
  patch: readonly PatchOperation[],
  contract: Contract,
): { index: number; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const writes = patch
    .map((operation, at) => ({ operation, at }))
    .filter(({ operation }) => operation.op !== "test" && operation.path !== "/revision");
  const appended = writes.filter(({ operation }) => operation.path === "/requirements/-");
  if (appended.length > 0) {
    if (writes.length !== 1 || appended[0]?.operation.op !== "add") {
      errors.push(
        refuse(
          "intent/patch-out-of-bounds",
          "a patch that adds a requirement adds exactly one and writes nothing else but the revision",
          "/contractPatch",
        ),
      );
    }
    return { index: contract.requirements.length, errors };
  }
  const [first] = patch;
  const guarded = /^\/requirements\/(\d+)\/id$/.exec(first?.path ?? "");
  const index = guarded === null ? -1 : Number(guarded[1]);
  const existing = contract.requirements[index];
  if (first?.op !== "test" || existing === undefined || first.value !== existing.id) {
    errors.push(
      refuse(
        "intent/patch-unguarded",
        "a patch that changes a requirement must start by testing that requirement's id",
        "/contractPatch/0",
      ),
    );
    return { index, errors };
  }
  if (writes.length === 0) {
    errors.push(refuse("intent/patch-empty", "the patch changes no requirement", "/contractPatch"));
  }
  for (const { operation, at } of writes) {
    const prefix = `/requirements/${index}/`;
    const field = operation.path.startsWith(prefix) ? operation.path.slice(prefix.length) : "";
    if (field === "" || field.includes("/") || field === "id" || field === "kind") {
      errors.push(
        refuse(
          "intent/patch-out-of-bounds",
          `the patch may change only the fields of requirement "${existing.id}" and the revision, not ${operation.path}`,
          `/contractPatch/${at}/path`,
        ),
      );
    }
  }
  return { index, errors };
}

/**
 * Judges a model's answer for one component. It must match the schema, name the component it
 * was asked about and be written against the current revision. An answer that proposes
 * nothing carries no patch. An answer that proposes a requirement touches exactly one, of a
 * kind a script can check, and is then checked like any person's proposal.
 */
export function checkIntent(root: string, component: string, value: unknown): IntentResult {
  const schema = readJson(resolve(root, INTENT_AGENT_DIR, "output.schema.json"), "intent");
  if (!schema.ok) return schema;
  if (!isRecord(schema.value)) {
    return {
      ok: false,
      errors: [refuse("intent/no-schema", "the output schema is not an object")],
    };
  }
  // The schema is a signed file, compiled each time so a signed change takes effect.
  const { $id: _, ...anonymous } = schema.value;
  const validate = ajv.compile<IntentAnswer>(anonymous);
  if (!validate(value)) return { ok: false, errors: fromSchemaErrors(validate.errors) };
  const answer = value;
  const errors: ValidationError[] = [];

  if (answer.component !== component) {
    errors.push(
      refuse(
        "intent/wrong-component",
        `the answer is about "${answer.component}", not "${component}"`,
        "/component",
      ),
    );
  }
  if (answer.restatement.trim() === "" || answer.rationale.trim() === "") {
    errors.push(
      refuse("intent/empty-text", "the restatement and the rationale must say something"),
    );
  }
  const contract = contractFor(root, component);
  if (contract === undefined) {
    return {
      ok: false,
      errors: [...errors, refuse("intent/unknown-contract", `no valid contract "${component}"`)],
    };
  }
  if (answer.baseRevision !== contract.revision) {
    errors.push(
      refuse(
        "intent/stale-base",
        `the answer was written against revision ${answer.baseRevision}, but the contract is at revision ${contract.revision}`,
        "/baseRevision",
      ),
    );
  }

  if (answer.outcome !== "requirement") {
    if (answer.contractPatch !== undefined) {
      errors.push(
        refuse(
          "intent/unexpected-patch",
          `a ${answer.outcome} answer proposes nothing, so it carries no patch`,
          "/contractPatch",
        ),
      );
    }
    const covering = contract.requirements.find((each) => each.id === answer.coveredBy);
    if (answer.outcome === "already-covered" && covering === undefined) {
      errors.push(
        refuse(
          "intent/unknown-requirement",
          "an already-covered answer names the existing requirement that covers the intent",
          "/coveredBy",
        ),
      );
    }
    if (answer.outcome === "no-kind-fits" && answer.coveredBy !== undefined) {
      errors.push(
        refuse(
          "intent/unexpected-covered-by",
          "a no-kind-fits answer names no requirement",
          "/coveredBy",
        ),
      );
    }
    return errors.length > 0
      ? { ok: false, errors }
      : { ok: true, answer, proposal: undefined, before: covering, after: covering };
  }

  if (answer.coveredBy !== undefined) {
    errors.push(
      refuse(
        "intent/unexpected-covered-by",
        "a requirement answer names no covering requirement",
        "/coveredBy",
      ),
    );
  }
  const patch = validatePatch(answer.contractPatch);
  if (answer.contractPatch === undefined || !patch.ok) {
    errors.push(
      refuse("intent/no-patch", "a requirement answer carries a contract patch", "/contractPatch"),
      ...(patch.ok || answer.contractPatch === undefined ? [] : patch.errors),
    );
    return { ok: false, errors };
  }
  const target = patchTarget(patch.patch, contract);
  errors.push(...target.errors);
  if (errors.length > 0) return { ok: false, errors };

  const before = contract.requirements[target.index];
  const applied = applyPatch(contract, patch.patch);
  const requirements =
    applied.ok && isRecord(applied.value) && Array.isArray(applied.value.requirements)
      ? applied.value.requirements
      : [];
  const proposed: unknown = requirements[target.index];
  if (isRecord(proposed) && proposed.kind === "manual") {
    return {
      ok: false,
      errors: [
        refuse(
          "intent/manual-kind",
          "a model may not propose a hand test: a person writes those",
          "/contractPatch",
        ),
      ],
    };
  }
  const proposal = checkProposal(root, {
    contract: component,
    baseRevision: answer.baseRevision,
    reason: answer.restatement,
    patch: patch.patch,
  });
  if (!proposal.ok) return proposal;
  const after = proposal.contract.requirements[target.index];
  if (
    after === undefined ||
    proposal.contract.requirements.length > contract.requirements.length + 1
  ) {
    return {
      ok: false,
      errors: [
        refuse(
          "intent/patch-out-of-bounds",
          "the patch must leave one requirement added or changed",
        ),
      ],
    };
  }
  const known = partNames(contract);
  const unknown = requirementParts(after).find((part) => !known.includes(part));
  if (unknown !== undefined) {
    return {
      ok: false,
      errors: [
        refuse(
          "intent/unknown-part",
          `part "${unknown}" was not in the model input`,
          "/contractPatch",
        ),
      ],
    };
  }
  if (JSON.stringify(before) === JSON.stringify(after)) {
    return {
      ok: false,
      errors: [
        refuse(
          "intent/patch-empty",
          "the patch leaves the requirement as it was",
          "/contractPatch",
        ),
      ],
    };
  }
  return { ok: true, answer, proposal: proposal.proposal, before, after };
}

/**
 * What a script will do for one requirement, in plain words. This is written by code from the
 * requirement itself, never by a model, so a reader can hold the model's restatement against it.
 */
export function describeRequirement(
  requirement: Requirement,
  tokens: Record<string, string> | null = null,
): string {
  const value = (token: string) => {
    const resolved = tokens?.[token];
    return resolved === undefined ? `\`${token}\`` : `\`${token}\` (${resolved} today)`;
  };
  switch (requirement.kind) {
    case "token-binding":
      return `Reads the component's stylesheet and fails unless the \`${requirement.property}\` of the \`${requirement.part}\` part is written as the token ${value(requirement.token)}. A literal value fails even when it looks the same.`;
    case "style-equals-token":
      return `Opens the page and fails unless the rendered \`${requirement.property}\` of the \`${requirement.part}\` part equals the value of the token ${value(requirement.token)}.`;
    case "min-size":
      return `Opens the page, measures the \`${requirement.part}\` part and fails if it is smaller than ${requirement.width} by ${requirement.height} CSS pixels.`;
    case "max-count":
      return `Opens the page, counts the elements matching \`${requirement.selector}\` inside the \`${requirement.part}\` part and fails if there are more than ${requirement.max}.`;
    case "largest-text":
      return `Opens the page and fails unless the text of the \`${requirement.part}\` part is larger than the text of each of: ${requirement.than.map((part) => `\`${part}\``).join(", ")}.`;
    case "accessible-name":
      return `Opens the page, reads the accessible name of the \`${requirement.part}\` part and fails unless it matches \`${requirement.pattern}\`.`;
    case "axe":
      return "Opens the page, runs the axe accessibility rules on the component and fails on any violation.";
    case "manual":
      return `No script checks this. A person attests, for each contract revision: "${requirement.statement}"`;
  }
}

const fenced = (value: unknown) => ["```json", JSON.stringify(value, null, 2), "```"];

/**
 * The pull request's description for an intent that became a requirement. The person's
 * sentence comes first, then what a script will check, written by a script. The model's own
 * words come after, marked as the model's.
 */
export function intentBody(
  intent: string,
  checked: Extract<IntentResult, { ok: true }>,
  contract: Contract,
  tokens: Record<string, string> | null = null,
): string {
  const { answer, before, after } = checked;
  const lines = [
    "> **A person stated an intent. A model proposed the requirement below. Nothing is decided.** Owners decide by signing or declining.",
    "",
    "## The intent, as written",
    "",
    `> ${intent.replace(/\s+/g, " ").trim()}`,
    "",
  ];
  if (after !== undefined) {
    lines.push(
      "## What a script will check",
      "",
      "A script wrote this section from the proposed requirement. It is what will be enforced if this merges.",
      "",
      `**\`${after.id}\`** (\`${after.kind}\`), in each of: ${contract.scenarios.map((scenario) => `\`${scenario}\``).join(", ")}.`,
      "",
      describeRequirement(after, tokens),
      "",
      before === undefined ? "## The new requirement" : "## The requirement, before and after",
      "",
      ...(before === undefined ? [] : [...fenced(before), ""]),
      ...fenced(after),
      "",
    );
  }
  lines.push(
    "## The model's restatement",
    "",
    "A model wrote this section and the next. Compare them with the section a script wrote.",
    "",
    answer.restatement,
    "",
    "## The model's rationale",
    "",
    answer.rationale,
  );
  return lines.join("\n");
}
