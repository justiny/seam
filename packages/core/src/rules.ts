// Delegation rules: people sign a rule once, and a machine account acts under it without a
// signature each time. A rule is a signed file (INV-2), read from the base branch (INV-9).
// Scripts check every condition. No model takes part (INV-4).

import { existsSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import postcss from "postcss";
import ruleSchema from "../../../schemas/rule.schema.json" with { type: "json" };
import { automationHistory } from "./automation.ts";
import { type Bundle, loadBundle, validateBundle } from "./bundle.ts";
import type { Contract } from "./contract.ts";
import type { GitHubPort, PullRequestDetail } from "./github.ts";
import { editablePaths } from "./implement.ts";
import { bundlePath, DB_FILE, readScans } from "./index-db.ts";
import type { RuleCheck, SignaturesInput, SignaturesResult } from "./signatures.ts";
import { tokenCustomProperty } from "./tokens.ts";
import {
  ajv,
  fromSchemaErrors,
  mergeErrors,
  readJson,
  type ValidationError,
} from "./validation.ts";

export const RULES_DIR = join(".seam", "rules");

export interface Rule {
  name: string;
  /** GitHub login of the machine account the rule covers. */
  agent: string;
  action: "merge";
  conditions: {
    /** The contract whose code and stylesheets may change. */
    contract: string;
    change: "literal-to-token";
    rendered: "unchanged";
  };
  /** GitHub logins of the people who signed the rule. */
  signedBy: string[];
}

export type RuleResult = { ok: true; rule: Rule } | { ok: false; errors: ValidationError[] };

const validateSchema = ajv.compile<Rule>(ruleSchema);

export function validateRule(value: unknown): RuleResult {
  if (validateSchema(value)) return { ok: true, rule: value };
  return { ok: false, errors: mergeErrors([], fromSchemaErrors(validateSchema.errors)) };
}

/** Reads one rule file. Its name has to match the file's, so a rule has one place. */
export function loadRule(path: string): RuleResult {
  const json = readJson(path, "rule");
  if (!json.ok) return json;
  const result = validateRule(json.value);
  if (!result.ok || `${result.rule.name}.json` === basename(path)) return result;
  return {
    ok: false,
    errors: [
      {
        code: "rule/name-mismatch",
        pointer: "/name",
        message: `the rule is named "${result.rule.name}" but its file is ${basename(path)}`,
      },
    ],
  };
}

/** Every `.seam/rules/*.json` under root, sorted, as absolute paths. */
export function rulePaths(root: string): string[] {
  const directory = join(root, RULES_DIR);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => join(directory, name));
}

/** A value written out in place, such as `24px` or `#fff`. Never a function call. */
const LITERAL = /^[#.\w%-]+(?:\s+[#.\w%-]+)*$/;

/** Only a binding with a rendered counterpart can demonstrate an unchanged result. */
function measuredBindings(contract: Contract) {
  return contract.requirements.flatMap((binding) => {
    if (binding.kind !== "token-binding") return [];
    const selector = contract.source.parts?.[binding.part];
    if (!selector) return [];
    const measured = contract.requirements.some(
      (r) =>
        r.kind === "style-equals-token" &&
        r.part === binding.part &&
        r.property === binding.property &&
        r.token === binding.token,
    );
    return measured ? [{ selector, property: binding.property, token: binding.token }] : [];
  });
}

/** Reconstruct each allowed line from the base CSS, preserving everything outside the value. */
function allowedLines(before: string, bindings: ReturnType<typeof measuredBindings>) {
  const lines = before.split("\n");
  const allowed = new Map<number, Set<string>>();
  const css = postcss.parse(before);
  css.walkDecls((decl) => {
    const parent = decl.parent;
    const start = decl.source?.start;
    if (!start || start.line !== decl.source?.end?.line || !LITERAL.test(decl.value)) return;
    // A shared selector or conditional style may affect a part the scan did not measure.
    if (parent?.type !== "rule" || parent.parent?.type !== "root") return;
    const index = start.line - 1;
    const line = lines[index];
    if (line === undefined) return;
    const offset = start.column - 1 + decl.prop.length + (decl.raws.between?.length ?? 0);
    if (!line.startsWith(decl.value, offset)) return;
    for (const binding of bindings) {
      if (decl.prop !== binding.property) continue;
      if (parent.selector.replaceAll("'", '"') !== binding.selector.replaceAll("'", '"')) continue;
      const token = `var(${tokenCustomProperty(binding.token)})`;
      const options = allowed.get(index) ?? new Set<string>();
      options.add(line.slice(0, offset) + token + line.slice(offset + decl.value.length));
      allowed.set(index, options);
    }
  });
  return allowed;
}

/** One file a pull request changes, as the base branch and the pull request each hold it. */
export interface ChangedText {
  path: string;
  before: string | undefined;
  after: string | undefined;
}

/** Everything a script needs to decide whether a rule covers a pull request. */
export interface RuleFacts {
  /** The contract the rule names, from the base branch. Undefined when it is not there. */
  contract: Contract | undefined;
  changedFiles: readonly string[];
  /** Both texts of each changed file. Empty when the paths already rule the change out. */
  files: readonly ChangedText[];
  headSha: string;
  /** The newest deployed scan. */
  baseScan: Bundle | undefined;
  /** The scan of the pull request's head commit. */
  headScan: Bundle | undefined;
}

/** Why the changed paths alone put a pull request outside a rule. Empty when they do not. */
function pathReasons(rule: Rule, contract: Contract | undefined, changed: readonly string[]) {
  if (contract === undefined) {
    return [`The base branch has no contract named ${rule.conditions.contract}.`];
  }
  const editable = editablePaths(contract);
  const outside = changed.filter((path) => !editable.includes(path));
  const [first] = outside;
  if (first === undefined) return [];
  return [
    first.startsWith(".seam/")
      ? `It changes ${first}, and no rule covers a file under .seam/.`
      : `It changes ${first}, which is not the code or a stylesheet of ${contract.id}.`,
  ];
}

/** Why the text changes are not all literal-to-token swaps. */
function changeReasons(contract: Contract, files: readonly ChangedText[]): string[] {
  const bindings = measuredBindings(contract);
  if (!bindings.length)
    return [`${contract.id} has no token binding with a matching rendered check.`];

  let swaps = 0;
  for (const { path, before, after } of files) {
    if (before === undefined) return [`It adds ${path}.`];
    if (after === undefined) return [`It removes ${path}.`];
    if (!contract.source.styles?.includes(path)) return [`${path} is not a measured stylesheet.`];
    let allowed: Map<number, Set<string>>;
    try {
      allowed = allowedLines(before, bindings);
    } catch {
      return [`Cannot identify the declarations in ${path}.`];
    }
    const old = before.split("\n");
    const now = after.split("\n");
    if (old.length !== now.length) return [`It adds or removes lines in ${path}.`];
    for (const [index, line] of now.entries()) {
      const was = old[index] ?? "";
      if (line === was) continue;
      if (!allowed.get(index)?.has(line)) {
        return [`Line ${index + 1} of ${path} is not a measured literal-to-token swap.`];
      }
      swaps += 1;
    }
  }
  return swaps === 0 ? ["It replaces no literal with a token."] : [];
}

/** Why the two scans do not show the rendered result is unchanged. */
function renderedReasons(
  contract: Contract,
  headSha: string,
  baseScan: Bundle | undefined,
  headScan: Bundle | undefined,
): string[] {
  if (headScan === undefined) return ["The scan of this pull request could not be read yet."];
  if (baseScan === undefined) return ["There is no deployed scan to compare with."];
  if (headScan.inputs.build !== headSha) {
    return ["The pull request's scan is of an earlier commit than its current head."];
  }
  for (const [name, scan] of [
    ["deployed scan", baseScan],
    ["pull request's scan", headScan],
  ] as const) {
    const scanned = scan.inputs.contracts.find((entry) => entry.id === contract.id);
    if (scanned?.revision !== contract.revision) {
      return [`The ${name} did not check revision ${contract.revision} of ${contract.id}.`];
    }
  }
  const tokens = (scan: Bundle) =>
    scan.inputs.contracts.find((entry) => entry.id === contract.id)?.tokens;
  if (tokens(baseScan) !== tokens(headScan)) return ["The two scans read different tokens."];

  const rendered = contract.requirements.filter((r) => r.kind === "style-equals-token");
  if (rendered.length === 0) {
    return [
      `${contract.id} has no style-equals-token requirement, so nothing measures the result.`,
    ];
  }
  for (const requirement of rendered) {
    for (const scenario of contract.scenarios) {
      const find = (scan: Bundle) => {
        const matches = scan.observations.filter(
          (o) =>
            o.contract === contract.id &&
            o.requirement === requirement.id &&
            o.scenario === scenario,
        );
        return matches.length === 1 && matches[0]?.check === requirement.kind
          ? matches[0]
          : undefined;
      };
      const base = find(baseScan);
      const head = find(headScan);
      const where = `${requirement.id} in ${scenario}`;
      if (base === undefined || head === undefined) {
        return [`${where} was not checked in both scans.`];
      }
      if (base.outcome !== "pass" || head.outcome !== "pass") {
        return [`${where} does not pass in both scans.`];
      }
      if (base.observed !== head.observed) {
        return [`${where} rendered ${base.observed} before and ${head.observed} now.`];
      }
    }
  }
  return [];
}

/** Why a rule does not cover a pull request, as plain sentences. Empty when it does. */
export function ruleUnmet(rule: Rule, facts: RuleFacts): string[] {
  const paths = pathReasons(rule, facts.contract, facts.changedFiles);
  if (paths.length > 0 || facts.contract === undefined) return paths;
  const change = changeReasons(facts.contract, facts.files);
  if (change.length > 0) return change;
  return renderedReasons(facts.contract, facts.headSha, facts.baseScan, facts.headScan);
}

/** What the policy reads from the base branch to check rules. */
export interface RuleBase {
  /** The default branch, where the rules and contracts were read. */
  ref: string;
  contracts: readonly { path: string; contract: Contract }[];
  rules: readonly Rule[];
  /** The newest deployed scan, when there is one. */
  scan: Bundle | undefined;
}

/**
 * Checks each base-branch rule that names the author as its agent against one pull request.
 * It gathers the file texts and the pull request's scan through the port. Both are data from
 * the pull request, and only scripts read them.
 */
export async function checkRules(
  github: GitHubPort,
  base: RuleBase,
  detail: PullRequestDetail,
): Promise<RuleCheck[]> {
  const mine = base.rules.filter(
    (rule) => rule.agent.toLowerCase() === detail.author.login.toLowerCase(),
  );
  const changed = [...new Set(detail.changedFiles)];
  const checks: RuleCheck[] = [];
  let headScan: Bundle | undefined;
  let scanRead = false;

  for (const rule of mine) {
    const check = (unmet: string[]) =>
      checks.push({ name: rule.name, agent: rule.agent, signedBy: [...rule.signedBy], unmet });
    if (detail.baseRef === undefined) {
      check(["The pull request's target branch is unknown."]);
      continue;
    }
    if (detail.baseRef !== base.ref) {
      check([`It merges into ${detail.baseRef}, and the rule was read from ${base.ref}.`]);
      continue;
    }
    const contract = base.contracts.find(
      (entry) => entry.contract.id === rule.conditions.contract,
    )?.contract;
    const early = pathReasons(rule, contract, changed);
    if (early.length > 0) {
      check(early);
      continue;
    }

    const files: ChangedText[] = [];
    for (const path of changed) {
      const [before, after] = await Promise.all([
        github.fileAt(path, base.ref),
        github.fileAt(path, detail.headSha),
      ]);
      files.push({ path, before: before?.text, after: after?.text });
    }
    if (!scanRead) {
      scanRead = true;
      try {
        const found = validateBundle(await github.pullRequestScan(detail.headSha));
        if (found.ok) headScan = found.bundle;
      } catch {
        // Left undefined: the rule then says the scan could not be read.
      }
    }
    check(
      ruleUnmet(rule, {
        contract,
        changedFiles: changed,
        files,
        headSha: detail.headSha,
        baseScan: base.scan,
        headScan,
      }),
    );
  }
  return checks;
}

const RULE_FILE = /^\.seam\/rules\/[^/]+\.json$/;

/**
 * What the signatures policy needs to know about rules for one pull request: whether a
 * base-branch rule covers it, and the signers any rule file it changes claims. CI and the
 * server both build their input here (INV-8).
 */
export async function ruleInputs(
  github: GitHubPort,
  base: RuleBase,
  detail: PullRequestDetail,
): Promise<Pick<SignaturesInput, "ruleChecks" | "changedRules">> {
  const changedRules: { path: string; signedBy: string[] }[] = [];
  for (const path of new Set(detail.changedFiles)) {
    if (!RULE_FILE.test(path)) continue;
    const file = await github.fileAt(path, detail.headSha);
    if (file === undefined) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(file.text);
    } catch {
      continue;
    }
    // A file that is not a valid rule is seam/contract's to refuse.
    const rule = validateRule(parsed);
    if (rule.ok) changedRules.push({ path, signedBy: rule.rule.signedBy });
  }
  return { ruleChecks: await checkRules(github, base, detail), changedRules };
}

/**
 * The newest deployed scan in the local index: the newest bundle a hosted runner wrote. A
 * scan made on this machine is never the one to compare with.
 */
export function deployedScan(root: string): Bundle | undefined {
  const db = resolve(root, DB_FILE);
  const newest = readScans(db).find((scan) => scan.runner === "hosted");
  const path = newest === undefined ? undefined : bundlePath(db, newest.run);
  if (path === undefined) return undefined;
  const loaded = loadBundle(resolve(root, path));
  return loaded.ok ? loaded.bundle : undefined;
}

/** The checks a pull request must pass before an agent merges it under a rule. */
const REQUIRED_CHECKS = ["seam/contract", "seam/scan"];

export type Delegated =
  | { status: "merged"; rule: string; signedBy: string[]; commit: string }
  | { status: "refused"; reasons: string[] };

/** The lines a merge under a rule carries, so the ledger can find it. */
export function ruleTrailers(rule: { name: string; signedBy: readonly string[] }): string {
  return `Seam-Rule: ${rule.name}\nSeam-Rule-Signed-By: ${rule.signedBy.join(", ")}`;
}

/**
 * Merges a pull request as the rule's agent, when the policy says a rule covers it. The
 * policy's answer is passed in, freshly computed from the base branch. The posted
 * seam/signatures status is never read here, so a forged status moves nothing.
 */
export async function mergeUnderRule(
  bot: GitHubPort,
  detail: PullRequestDetail,
  result: SignaturesResult,
  agent: string | undefined,
  root: string,
): Promise<Delegated> {
  if (detail.open === false) {
    return { status: "refused", reasons: ["This pull request is no longer open."] };
  }
  if (!result.satisfied || result.rule === undefined) {
    return {
      status: "refused",
      reasons: result.satisfied
        ? ["People signed this pull request, so no rule is needed. A person merges it."]
        : result.reasons,
    };
  }
  const viewer = await bot.viewer();
  if (agent === undefined || viewer.login.toLowerCase() !== agent.toLowerCase()) {
    return {
      status: "refused",
      reasons: [
        `Rule ${result.rule.name} lets ${agent ?? "its agent"} merge. This token belongs to ${viewer.login}.`,
      ],
    };
  }
  if (viewer.id !== undefined && viewer.id !== detail.author.id)
    return {
      status: "refused",
      reasons: ["Automation paused. The token identity does not match the pull request author ID."],
    };
  const live = (await automationHistory(bot, root)).find((p) => p.number === detail.number);
  if (!live?.open || live.headSha !== detail.headSha)
    return {
      status: "refused",
      reasons: ["Automation paused. The reviewed pull request head is missing or changed."],
    };
  const checks = await bot.checks(detail.headSha);
  const waiting = REQUIRED_CHECKS.filter((name) => {
    const matches = checks.filter((check) => check.name === name);
    return matches.length === 0 || matches.some((check) => check.state !== "success");
  });
  if (waiting.length > 0) {
    return { status: "refused", reasons: [`${waiting.join(" and ")} has not passed.`] };
  }
  const merged = await bot.merge(detail.number, {
    sha: detail.headSha,
    title: `Merge pull request #${detail.number} under rule ${result.rule.name}`,
    message: `${detail.title ?? ""}\n\n${ruleTrailers(result.rule)}`.trim(),
  });
  return {
    status: "merged",
    rule: result.rule.name,
    signedBy: result.rule.signedBy,
    commit: merged.sha,
  };
}

/** The rule a commit message names, from its `Seam-Rule: <name>` line. */
export function ruleTrailer(message: string): string | undefined {
  for (const line of message.split(/\r?\n/)) {
    const match = /^Seam-Rule:\s*([a-z0-9]+(?:-[a-z0-9]+)*)\s*$/.exec(line);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}
