// Contract to code: a coding agent edits a copy of the checkout to fix one open finding, and
// a script judges where it wrote before anything is published. Nothing here runs the agent,
// and the agent never runs any of this (INV-1). Whether the fix works is decided later, by
// the scan of the pull request.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { automationHistory, incomplete, isImplementation } from "./automation.ts";
import { loadBundle } from "./bundle.ts";
import type { Contract } from "./contract.ts";
import { rememberPublication } from "./decisions.ts";
import { buildDraftInput, type DraftInput, openFinding } from "./draft.ts";
import type { Finding } from "./findings.ts";
import type { GitHubPort, PastPullRequest } from "./github.ts";
import { findingTrailers } from "./github.ts";
import { bundlePath, DB_FILE, readScans } from "./index-db.ts";
import { requireNonOwner } from "./review.ts";
import { ajv, fromSchemaErrors, isRecord, readJson, type ValidationError } from "./validation.ts";

export const IMPLEMENT_AGENT_DIR = join(".seam", "agents", "implement");

/** How many times an agent may try one finding while it stays failing. */
export const ATTEMPT_LIMIT = 2;
/** A changed file larger than this is refused. A fix to a component is small. */
const MAX_FILE_BYTES = 200_000;

export type ImplementOutcome = "changed" | "out-of-reach" | "cannot-fix";

/** What the agent says once it has stopped. Its edits are read from the files, not from this. */
export interface ImplementAnswer {
  findingKey: string;
  outcome: ImplementOutcome;
  summary: string;
  rationale: string;
  /** With `out-of-reach`: the file that holds the cause. */
  causeFile?: string;
}

/** What the agent is told: everything a draft is told, and the files it may edit. */
export interface ImplementInput extends DraftInput {
  editable: string[];
}

/** What one run left behind: the agent's answer and every file that differs from the commit. */
export interface ChangeSet {
  findingKey: string;
  /** The commit the agent's copy was made from. */
  base: string;
  /** A new failure, even after a pass on the same commit, needs a fresh run. */
  failedRun: string;
  contractRevision: number;
  answer: unknown;
  /** Changed and new files, with their whole new text. */
  files: { path: string; text: string }[];
  /** Files the agent deleted. */
  removed: string[];
}

const refuse = (code: string, message: string, pointer = ""): ValidationError => ({
  code,
  pointer,
  message,
});

/**
 * The files an agent may edit for a contract: its code file and its stylesheets. The tokens
 * file is left out on purpose, though the contract's `source` names it. A token's value is a
 * design decision shared by every contract, and changing it would make a failing check pass
 * by moving the target.
 */
export function editablePaths(contract: Contract): string[] {
  const code = contract.source.code.split("#")[0] ?? "";
  return [...new Set([code, ...(contract.source.styles ?? [])])].filter((path) => path !== "");
}

export type ImplementInputResult =
  { ok: true; input: ImplementInput } | { ok: false; errors: ValidationError[] };

export async function buildImplementInput(
  root: string,
  findingKey: string,
  commitMessages?: (sha: string) => string[] | undefined,
): Promise<ImplementInputResult> {
  const built = await buildDraftInput(root, findingKey, commitMessages);
  if (!built.ok) return built;
  const { requirementIndex: _, ...contract } = built.input.contract;
  return { ok: true, input: { ...built.input, editable: editablePaths(contract) } };
}

/** Compare real files so aliases of an editable path stay in reach. */
function regularFile(root: string, path: string): string | undefined {
  try {
    const file = realpathSync(resolve(root, path));
    if (file.startsWith(realpathSync(root) + sep) && statSync(file).isFile()) return file;
  } catch {
    return undefined;
  }
  return undefined;
}

export type ChangeResult =
  | {
      ok: true;
      answer: ImplementAnswer;
      finding: Finding;
      /** Empty unless the outcome is `changed`. */
      files: { path: string; text: string }[];
    }
  | { ok: false; errors: ValidationError[] };

/**
 * Judges what one run left behind. The change set is data a job with a model wrote, so every
 * part is checked: its shape, the finding it names, the commit it was made from, and above
 * all where it wrote. A path under `.seam/` or outside the contract's code and stylesheets
 * refuses the whole change. `head` is the commit of the checkout doing the judging.
 */
export function checkChange(
  root: string,
  findingKey: string,
  head: string,
  value: unknown,
  readBase: (path: string) => string | undefined = (path) => currentText(root, path),
): ChangeResult {
  if (
    !isRecord(value) ||
    typeof value.findingKey !== "string" ||
    typeof value.base !== "string" ||
    !Array.isArray(value.files) ||
    !Array.isArray(value.removed) ||
    !value.removed.every((path) => typeof path === "string") ||
    !value.files.every(
      (file) => isRecord(file) && typeof file.path === "string" && typeof file.text === "string",
    )
  ) {
    return { ok: false, errors: [refuse("implement/not-a-change-set", "not a change set")] };
  }
  const files: { path: string; text: string }[] = [];
  for (const file of value.files) {
    if (isRecord(file) && typeof file.path === "string" && typeof file.text === "string") {
      files.push({ path: file.path, text: file.text });
    }
  }
  const removed = value.removed.filter((path) => typeof path === "string");

  const schema = readJson(resolve(root, IMPLEMENT_AGENT_DIR, "output.schema.json"), "implement");
  if (!schema.ok) return schema;
  if (!isRecord(schema.value)) {
    return { ok: false, errors: [refuse("implement/no-schema", "the output schema is unusable")] };
  }
  const { $id: _, ...anonymous } = schema.value;
  const validate = ajv.compile<ImplementAnswer>(anonymous);
  if (!validate(value.answer)) return { ok: false, errors: fromSchemaErrors(validate.errors) };
  const answer = value.answer;

  const errors: ValidationError[] = [];
  if (value.findingKey !== findingKey || answer.findingKey !== findingKey) {
    errors.push(
      refuse("implement/wrong-finding", `the change is not about "${findingKey}"`, "/findingKey"),
    );
  }
  if (value.base !== head) {
    errors.push(
      refuse(
        "implement/stale-base",
        `the change was made from commit ${value.base.slice(0, 7)}, and this checkout is at ${head.slice(0, 7)}`,
        "/base",
      ),
    );
  }
  if (answer.summary.trim() === "" || answer.rationale.trim() === "") {
    errors.push(refuse("implement/empty-text", "the summary and the rationale must say something"));
  }
  const current = openFinding(root, findingKey);
  if (!current.ok) return { ok: false, errors: [...errors, ...current.errors] };
  if (
    value.failedRun !== current.finding.failed.run ||
    value.contractRevision !== current.contract.revision
  ) {
    errors.push(
      refuse("implement/stale-finding", "the failure or contract has changed; run the agent again"),
    );
  }
  const allowed = editablePaths(current.contract);

  // Where it wrote. Checked whatever the agent says its outcome was.
  for (const path of [...files.map((file) => file.path), ...removed]) {
    if (path === ".seam" || path.startsWith(".seam/")) {
      errors.push(
        refuse(
          "implement/signed-file",
          `${path} is a signed file. Only a merged pull request signed by its owners changes it.`,
          "/files",
        ),
      );
    } else if (!allowed.includes(path)) {
      errors.push(
        refuse(
          "implement/outside-source",
          `${path} is outside this contract's code and stylesheets (${allowed.join(", ")})`,
          "/files",
        ),
      );
    } else if (removed.includes(path)) {
      errors.push(refuse("implement/removed-file", `${path} was deleted`, "/removed"));
    }
  }
  const seen = new Set<string>();
  for (const file of files) {
    if (seen.has(file.path)) {
      errors.push(refuse("implement/duplicate-file", `${file.path} is listed twice`, "/files"));
    }
    seen.add(file.path);
    if (Buffer.byteLength(file.text) > MAX_FILE_BYTES) {
      errors.push(refuse("implement/too-large", `${file.path} is too large`, "/files"));
    } else if (allowed.includes(file.path) && errors.length === 0) {
      const original = readBase(file.path);
      if (original === undefined || original === file.text) {
        errors.push(
          refuse("implement/no-change", `${file.path} must change an existing file`, "/files"),
        );
      }
    }
  }
  const changed = files.length + removed.length > 0;
  if (answer.outcome === "changed" && !changed) {
    errors.push(
      refuse("implement/no-change", "the agent says it changed code, and no file differs"),
    );
  }
  if (answer.outcome !== "changed" && changed) {
    errors.push(
      refuse(
        "implement/unexpected-change",
        `the agent says "${answer.outcome}", and it changed files`,
        "/files",
      ),
    );
  }
  if (answer.outcome !== "out-of-reach" && answer.causeFile !== undefined) {
    errors.push(
      refuse("implement/unexpected-cause", "only an out-of-reach answer names a cause file"),
    );
  }
  if (answer.outcome === "out-of-reach") {
    const cause = answer.causeFile;
    const file = cause === undefined ? undefined : regularFile(root, cause);
    if (file === undefined) {
      errors.push(
        refuse("implement/unknown-cause", "an out-of-reach answer names a file in the checkout"),
      );
    } else if (allowed.some((path) => regularFile(root, path) === file)) {
      errors.push(
        refuse("implement/cause-in-reach", `${cause} is a file the agent may edit`, "/causeFile"),
      );
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, answer, finding: current.finding, files };
}

/**
 * The run in which the finding's present failing streak began: the first failure after its
 * last pass. Attempts are counted from here, so a finding that was fixed and fails again
 * later gets its attempts back.
 */
export function failingSince(
  root: string,
  finding: Finding,
  pulls: readonly PastPullRequest[] = [],
): string {
  const db = resolve(root, DB_FILE);
  let since = finding.failed.run;
  let failing = false;
  const streaks = new Set<string>();
  let confirmed = false;
  const runs = readScans(db)
    .map((scan) => scan.run)
    .sort();
  if (!runs.includes(finding.failed.run)) incomplete("the failing scan is missing from the index");
  for (const run of runs) {
    const path = bundlePath(db, run);
    const loaded = path === undefined ? undefined : loadBundle(path);
    if (loaded?.ok !== true || loaded.bundle.run !== run)
      incomplete(`scan ${run} cannot be verified`);
    let seen = false;
    for (const observation of loaded.bundle.observations) {
      if (
        observation.contract !== finding.contract ||
        observation.requirement !== finding.requirement ||
        observation.scenario !== finding.scenario ||
        observation.check !== finding.check
      ) {
        continue;
      }
      if (seen) incomplete(`scan ${run} has conflicting observations`);
      seen = true;
      if (run === finding.failed.run && observation.outcome === "fail") confirmed = true;
      if (observation.outcome === "fail" && !failing) {
        since = run;
        streaks.add(run);
      }
      if (observation.outcome !== "needs-person") failing = observation.outcome === "fail";
    }
  }
  if (!confirmed) incomplete("the indexed failure is absent from its scan");
  for (const pull of pulls) {
    if (!isImplementation(pull) || !findingTrailers(pull.body).includes(finding.key)) continue;
    const marker = trailer(pull.body, "Seam-Since");
    if (marker && !streaks.has(marker))
      incomplete(`the failing streak on #${pull.number} cannot be reconstructed from the scans`);
  }
  return since;
}

const trailer = (body: string, name: string): string | undefined =>
  new RegExp(`^${name}:\\s*(\\S+)\\s*$`, "m").exec(body)?.[1];

/**
 * The agent's earlier attempts at this finding in its present failing streak, oldest first.
 * The record is the pull requests themselves, open, closed or merged: each attempt's
 * description carries the finding, its number and the run the streak began in.
 */
export function attemptsFor(
  pulls: readonly PastPullRequest[],
  findingKey: string,
  since: string,
): { attempt: number; pull: PastPullRequest }[] {
  const attempts = pulls
    .filter(
      (pull) =>
        isImplementation(pull) &&
        findingTrailers(pull.body).includes(findingKey) &&
        trailer(pull.body, "Seam-Since") === since &&
        /^\d+$/.test(trailer(pull.body, "Seam-Attempt") ?? ""),
    )
    .map((pull) => ({ attempt: Number(trailer(pull.body, "Seam-Attempt")), pull }))
    .sort((a, b) => a.attempt - b.attempt);
  if (attempts.some((entry, index) => entry.attempt !== index + 1))
    incomplete("attempt numbers are missing or duplicated");
  return attempts;
}

/** The pull request text. What a script knows comes first; the agent's own words are marked. */
export function implementBody(
  checked: ChangeResult & { ok: true },
  attempt: number,
  since: string,
): string {
  const { answer, finding, files } = checked;
  const safe = (text: string) => text.replace(/^Seam-[A-Za-z-]+:/gm, (found) => `\\${found}`);
  return [
    "> **An agent wrote this change. Nothing is decided.** A script checked only where it wrote. The scan on this pull request decides whether it works, and a person reviews and merges it like any other change.",
    "",
    "## The finding",
    "",
    `\`${finding.key}\` expected \`${finding.failed.expected}\` and observed \`${finding.failed.observed}\`.`,
    "",
    "## What a script checked",
    "",
    `The change touches only: ${files.map((file) => `\`${file.path}\``).join(", ")}. Nothing under \`.seam/\` and nothing outside the contract's code and stylesheets.`,
    "",
    `This is attempt ${attempt} of ${ATTEMPT_LIMIT} for this finding.`,
    "",
    "## The agent's account",
    "",
    "An agent wrote this section. It is a claim, not a result.",
    "",
    safe(answer.summary.trim()),
    "",
    safe(answer.rationale.trim()),
    "",
    "Written by an agent through Seam.",
    "",
    `Seam-Finding: ${finding.key}`,
    `Seam-Attempt: ${attempt}`,
    `Seam-Since: ${since}`,
  ].join("\n");
}

export type PublishedChange =
  | {
      kind: "opened";
      attempt: number;
      pullRequest: { number: number; url: string };
      unlabelled?: string;
    }
  | { kind: "pending"; pullRequest: { number: number; url: string } }
  | { kind: "attempts-used"; attempts: { attempt: number; number: number; url: string }[] };

/**
 * Opens a pull request for a checked change, as the bot. Refuses when an open pull request
 * already names the finding, and when the attempts for this failing streak are used up.
 */
export async function publishChange(
  bot: GitHubPort,
  root: string,
  base: string,
  checked: ChangeResult & { ok: true },
): Promise<PublishedChange> {
  const { finding, files } = checked;
  const pulls = await automationHistory(bot, root);
  const pending = pulls.find(
    (pull) => pull.open && findingTrailers(pull.body).includes(finding.key),
  );
  if (pending !== undefined) {
    return { kind: "pending", pullRequest: { number: pending.number, url: pending.url } };
  }
  const since = failingSince(root, finding, pulls);
  const earlier = attemptsFor(pulls, finding.key, since);
  if (earlier.length >= ATTEMPT_LIMIT) {
    return {
      kind: "attempts-used",
      attempts: earlier.map(({ attempt, pull }) => ({
        attempt,
        number: pull.number,
        url: pull.url,
      })),
    };
  }
  await requireNonOwner(bot);
  const attempt = earlier.length + 1;
  // Atomic ref creation reserves one slot even for two independent CI runners.
  const streak = createHash("sha256")
    .update(JSON.stringify([finding.key, since]))
    .digest("hex");
  const branch = `seam/implement-${streak}-${attempt}`;
  // Cut from the commit the agent's copy was made from, so each file is replaced as it saw it.
  await bot.createBranch(branch, base);
  for (const file of files) {
    const existing = await bot.fileAt(file.path, branch);
    if (existing === undefined) throw new Error(`${file.path} is not on ${branch}`);
    await bot.putFile({
      path: file.path,
      branch,
      text: file.text,
      sha: existing.sha,
      message: `Fix ${finding.requirement} in ${file.path}\n\nSeam-Finding: ${finding.key}`,
    });
  }
  const pull = await bot.openPullRequest({
    title: `Fix: ${finding.requirement} in ${finding.scenario}`,
    head: branch,
    base: await bot.defaultBranch(),
    body: implementBody(checked, attempt, since),
  });
  await rememberPublication(
    root,
    bot,
    pull,
    files.map((file) => file.path),
  );
  const opened = {
    kind: "opened" as const,
    attempt,
    pullRequest: { number: pull.number, url: pull.url },
  };
  try {
    await bot.addLabels(pull.number, ["seam-implement"]);
    return opened;
  } catch (error) {
    return { ...opened, unlabelled: error instanceof Error ? error.message : "unknown error" };
  }
}

export interface AttemptStatus {
  attempt: number;
  number: number;
  url: string;
  /** Never "done": only the finding's own state, after a deploy and a scan, says that. */
  verdict: "failed" | "waiting" | "passed-scan" | "merged" | "closed";
  detail: string;
}

/** Where each attempt stands, judged by the scan's check on it and never by the agent. */
export async function attemptStatuses(
  github: GitHubPort,
  root: string,
  finding: Finding,
): Promise<AttemptStatus[]> {
  const pulls = await automationHistory(github, root);
  const statuses: AttemptStatus[] = [];
  for (const { attempt, pull } of attemptsFor(
    pulls,
    finding.key,
    failingSince(root, finding, pulls),
  )) {
    const scan = (await github.checks(pull.headSha)).find((check) => check.name === "seam/scan");
    const at = { attempt, number: pull.number, url: pull.url };
    if (scan?.state === "failure") {
      statuses.push({ ...at, verdict: "failed", detail: "seam/scan failed on it" });
    } else if (pull.merged) {
      statuses.push({
        ...at,
        verdict: "merged",
        detail:
          finding.state === "verified"
            ? "merged; a deployed scan has since passed and the finding is verified"
            : `merged; the finding is ${finding.state} and closes only when a deployed scan passes`,
      });
    } else if (!pull.open) {
      statuses.push({ ...at, verdict: "closed", detail: "closed without merging" });
    } else if (scan?.state === "success") {
      statuses.push({
        ...at,
        verdict: "passed-scan",
        detail: "seam/scan passed on it; a person reviews and merges",
      });
    } else {
      statuses.push({ ...at, verdict: "waiting", detail: "seam/scan has not finished" });
    }
  }
  return statuses;
}

/** Reads a file of the checkout, or undefined. For comparing a change with what is there. */
export function currentText(root: string, path: string): string | undefined {
  const full = resolve(root, path);
  return existsSync(full) ? readFileSync(full, "utf8") : undefined;
}
