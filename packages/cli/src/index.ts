// @seam/cli: the seam command.

import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  AGENT_DIR,
  ATTEMPT_LIMIT,
  attemptStatuses,
  automationClient,
  BUNDLES_DIR,
  type Bundle,
  buildDraftInput,
  buildImplementInput,
  buildIntentInput,
  type ChangeSet,
  type Contract,
  changedRequirements,
  checkChange,
  checkDraft,
  checkIntent,
  checkoutRepo,
  contractPaths,
  createGitHubClient,
  DB_FILE,
  deployedScan,
  describeSignatures,
  draftBody,
  evaluate,
  type Finding,
  type GitHubPort,
  gateBundle,
  gateMarkdown,
  IMPLEMENT_AGENT_DIR,
  INTENT_AGENT_DIR,
  intentBody,
  isRecord,
  loadBundle,
  loadContract,
  loadOwners,
  loadRule,
  loadTokens,
  mergeUnderRule,
  OWNERS_PATH,
  type Owners,
  type PullRequestDetail,
  personToken,
  publishChange,
  publishDraft,
  type Rule,
  readFindings,
  rebuildIndex,
  resolveToken,
  ruleInputs,
  rulePaths,
  type SignaturesResult,
  type ValidationError,
  validateContract,
  validateWorkspace,
} from "@seam/core";
import { renderScenarios, scan, writeBundle } from "@seam/scanner";
import { DEFAULT_PORT, startServer } from "@seam/server";
import manifest from "../package.json" with { type: "json" };
import { evalReport, runEvals } from "./eval.ts";
import { collectChanges, copyOfCommit } from "./implement.ts";
import { starter, stories } from "./init.ts";
import { runIntentEvals } from "./intent-eval.ts";
import { type ModelOptions, type ModelResult, maskedEnv, modelEnv, runModel } from "./model.ts";
import { researchReport } from "./research.ts";

export const version: string = manifest.version;

const USAGE = `Usage: seam <command>

Commands:
  init --storybook <folder | url> --owner <github login>
                                Write the first .seam folder from a Storybook: one agreement
      [--tokens <file>]         per component, one scenario per story, and one requirement,
                                that an accessibility check finds nothing. --owner signs for
                                every group to begin with. Refuses when .seam exists
  validate [file...]            Validate the scenario list and contracts, and check that each
                                scenario and token a contract names exists. With no files,
                                every .seam/contracts/*.json
  scan --target <url> --out <dir>
                                Scan a running build and write one bundle to <dir>.
      [--runner <name>]         Defaults to hosted on GitHub Actions, otherwise local
      [--latest <dir>]          A checkout of the default branch. Marks the bundle
                                rollout: pending when it holds a newer contract
  serve [--port <number>]       Start the local read API and UI on 127.0.0.1. Port 4174 by
                                default. It answers this machine only
  pull [--remote <name>]        Fetch the seam-bundles branch, copy bundles that are new into
                                seam-bundles/ and rebuild the index
  gate <bundle.json | dir>      Decide whether a scan blocks. Exits 1 on a failing observation
      [--summary <file>]        no exception covers, or on any scenario not checked. With a
                                directory, the newest bundle in it. --summary appends Markdown
      [--ahead-of <ref>]        The branch a pull request merges into. When nothing outside
                                .seam/ changed since it, a failure on a requirement the pull
                                request changed does not block: the contract is ahead
  signatures [--pr <number>]    Decide whether a pull request's changes under .seam/ have one
      [--post]                  named person from each owner group, and whether a machine
                                account's code change has an owner's approval or a signed
                                rule that covers it. Owners and rules are read from this
                                checkout, which must be the base branch. With no --pr, every
                                open pull request. --post sets the seam/signatures status
  delegate --pr <number>        Merge a machine account's pull request when a signed rule
                                covers it, with the bot token in SEAM_BOT_TOKEN. Decides
                                again from this checkout and never reads the posted status
  index rebuild                 Rebuild seam.db from the bundle files
      [--bundles <dir>]         Defaults to seam-bundles
  findings [--json]             List findings and their state, from seam.db, open pull
      [--offline]               requests and the signed files. --offline skips GitHub
  draft input <finding>         Print what the model reads about one finding, as JSON
  draft run <finding>           Run the model step for one finding and write its draft. The
      --out <file>              model gets no tools and no GitHub credentials
  draft check <finding> <file>  Check a draft: its shape, its evidence, the revision it was
                                written against and what its patch touches
  draft publish <finding> <file>
                                Check a draft, then open a pull request for it with the bot
                                token in SEAM_BOT_TOKEN. Runs no model
  implement input <finding>     Print what the coding agent reads about one finding, as JSON
  implement run <finding>       Let the coding agent edit a copy of this commit, and write
      --out <file>              down every file that differs. It gets no GitHub credentials
  implement check <finding> <file>
                                Check a change: it may touch only the contract's code and
                                stylesheets, and nothing under .seam/
  implement publish <finding> <file>
                                Check a change, then open a pull request for it with the bot
                                token in SEAM_BOT_TOKEN. Two attempts per finding. No model
  implement status <finding>    Where each attempt stands, from the scan's check on it
  intent input <component> "<sentence>"
                                Print what the model reads for one sentence of intent
  intent run <component> "<sentence>" --out <file>
                                Ask the model for one requirement that checks the intent
  intent check <component> <file>
                                Check the answer: its shape, the revision, and that it adds
                                or changes exactly one requirement a script can check
  intent publish <component> <file>
                                Check the answer, then open a pull request for it with the
                                bot token in SEAM_BOT_TOKEN
  intent eval [--runs <n>]      Run the eight cases in evals/intent-to-contract
  draft eval [--runs <n>]       Run the six cases in evals/draft-proposal against the model
  research report <file>        Summarize a private, human-coded pilot export offline
  tokens resolve <name>         Print a token's value and the tokens revision
      [--file <tokens.json>]    Needed only when contracts name different tokens files

Options:
  --version  Print the version
  --help     Print this help
`;

export interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function fail(exitCode: number, message: string): CliResult {
  return { exitCode, stdout: "", stderr: `${message}\n` };
}

function validate(files: readonly string[], cwd: string): CliResult {
  if (files.length === 0 && contractPaths(cwd).length === 0) {
    return fail(1, "seam validate: no contracts in .seam/contracts");
  }

  const reports = validateWorkspace(cwd, files);
  const lines: string[] = [];
  for (const report of reports) {
    if (report.errors.length === 0) {
      lines.push(`ok    ${report.path}  ${report.summary ?? ""}`.trimEnd());
      continue;
    }
    lines.push(`fail  ${report.path}`);
    for (const error of report.errors) {
      lines.push(`      ${error.code}  ${error.pointer || "(file)"}  ${error.message}`);
    }
  }
  const failed = reports.filter((report) => report.errors.length > 0).length;
  lines.push(`${reports.length - failed} valid, ${failed} invalid`);
  return { exitCode: failed === 0 ? 0 : 1, stdout: `${lines.join("\n")}\n`, stderr: "" };
}

/** The one tokens file the repo's contracts name, or why there is no single answer. */
function tokensFile(cwd: string): { path: string } | { problem: string } {
  const named = new Set<string>();
  for (const path of contractPaths(cwd)) {
    const loaded = loadContract(path);
    if (loaded.ok) named.add(loaded.contract.source.tokens);
  }
  const [only, ...others] = [...named];
  if (only === undefined) return { problem: "no valid contract names a tokens file; pass --file" };
  if (others.length > 0) return { problem: "contracts name different tokens files; pass --file" };
  return { path: only };
}

function tokensResolve(args: readonly string[], cwd: string): CliResult {
  const flag = args.indexOf("--file");
  const explicit = flag === -1 ? undefined : args[flag + 1];
  const names =
    flag === -1 ? args : args.filter((_, index) => index !== flag && index !== flag + 1);
  const [name, ...extra] = names;
  if (name === undefined || extra.length > 0 || (flag !== -1 && explicit === undefined)) {
    return fail(2, "Usage: seam tokens resolve <name> [--file <tokens.json>]");
  }

  let file = explicit;
  if (file === undefined) {
    const found = tokensFile(cwd);
    if ("problem" in found) return fail(1, `seam tokens resolve: ${found.problem}`);
    file = found.path;
  }

  const loaded = loadTokens(resolve(cwd, file));
  if (!loaded.ok) {
    const reasons = loaded.errors.map((error) => `${error.code}: ${error.message}`).join("; ");
    return fail(1, `seam tokens resolve: cannot use ${file} (${reasons})`);
  }
  const resolved = resolveToken(loaded.tokens, name);
  if (resolved === undefined) {
    return fail(1, `seam tokens resolve: token "${name}" is not in ${file}`);
  }
  return {
    exitCode: 0,
    stdout: `${resolved.value}  revision ${resolved.revision}  ${file}\n`,
    stderr: "",
  };
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body: unknown = await response.json();
  return body;
}

function headCommit(cwd: string): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

function printErrors(command: string, errors: readonly ValidationError[]): CliResult {
  const lines = errors.map(
    (error) => `      ${error.code}  ${error.pointer || "(file)"}  ${error.message}`,
  );
  return fail(1, [`${command}: failed`, ...lines].join("\n"));
}

async function scanCommand(args: readonly string[], cwd: string): Promise<CliResult> {
  const usage =
    "Usage: seam scan --target <url> --out <dir> [--runner <name>] [--latest <dir>] [--build <sha>]";
  let values: { target?: string; out?: string; runner?: string; latest?: string; build?: string };
  try {
    ({ values } = parseArgs({
      args: [...args],
      options: {
        target: { type: "string" },
        out: { type: "string" },
        runner: { type: "string" },
        latest: { type: "string" },
        build: { type: "string" },
      },
      allowPositionals: false,
    }));
  } catch (error) {
    return fail(
      2,
      `seam scan: ${error instanceof Error ? error.message : "bad arguments"}\n${usage}`,
    );
  }
  const { target, out } = values;
  if (target === undefined || out === undefined) return fail(2, usage);
  if (!/^https?:\/\//.test(target))
    return fail(2, `seam scan: --target must be an http(s) URL\n${usage}`);
  const runner = values.runner ?? (process.env.GITHUB_ACTIONS === "true" ? "hosted" : "local");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(runner)) {
    return fail(2, "seam scan: --runner must be lowercase letters, digits and hyphens");
  }

  const commit = headCommit(cwd);
  if (commit === undefined) return fail(1, "seam scan: not inside a git commit");

  // For a deployed build: the contracts on the default branch, to tell a rollout from drift.
  let latest: { id: string; revision: number }[] | undefined;
  if (values.latest !== undefined) {
    latest = [];
    for (const file of contractPaths(resolve(cwd, values.latest))) {
      const loaded = loadContract(file);
      if (!loaded.ok) return printErrors(`seam scan: ${relative(cwd, file)}`, loaded.errors);
      latest.push({ id: loaded.contract.id, revision: loaded.contract.revision });
    }
  }

  const result = await scan({
    root: cwd,
    target,
    runner,
    time: new Date(),
    commit,
    fetchJson,
    render: renderScenarios,
    ...(latest === undefined ? {} : { latest }),
    ...(values.build === undefined ? {} : { build: values.build }),
  });
  if (!result.ok) return printErrors("seam scan", result.errors);

  const written = writeBundle(resolve(cwd, out), result.bundle, result.artifacts);
  if (!written.ok) return printErrors("seam scan", written.errors);

  const { bundle } = result;
  const count = (outcome: string) =>
    bundle.observations.filter((observation) => observation.outcome === outcome).length;
  // A screenshot sits in the run's folder. Any other evidence is a source reference.
  const shots = new Set(result.artifacts.map((artifact) => artifact.name));
  const lines = [
    `wrote ${relative(cwd, written.path)}`,
    ...(bundle.rollout === undefined
      ? []
      : ["rollout pending: the default branch holds a newer contract than this build"]),
    `build ${bundle.inputs.build.slice(0, 7)}  scenarios checked ${bundle.coverage.checked.length}, not checked ${bundle.coverage.notChecked.length}  observations failed ${count("fail")}, passed ${count("pass")}, need a person ${count("needs-person")}`,
    ...bundle.coverage.notChecked.map(
      (entry) => `  not checked  ${entry.scenario}  ${entry.reason}`,
    ),
    ...bundle.observations.map((o) =>
      [
        `  ${o.outcome.padEnd(12)}  ${o.scenario}  ${o.requirement}`,
        `expected ${o.expected}`,
        `observed ${o.observed}`,
        ...(o.evidence === undefined
          ? []
          : [`evidence ${shots.has(o.evidence) ? `${bundle.run}/` : ""}${o.evidence}`]),
      ].join("  "),
    ),
  ];
  // The scan ran and its record is written. Whether a failing observation blocks anything
  // is for the caller to decide (P9 turns this into a check).
  return { exitCode: 0, stdout: `${lines.join("\n")}\n`, stderr: "" };
}

/**
 * What a pull request changed in its contracts, when it changed nothing else. `ref` is the
 * branch it merges into. Git answers both questions: which files differ since the two
 * branches parted, and what each contract held then. Any change outside `.seam/` means the
 * code moved too, and then no failure is excused.
 */
function aheadOfCode(
  cwd: string,
  ref: string,
  contracts: readonly Contract[],
): { changed: Map<string, Set<string>>; note?: string } | CliResult {
  const git = (...gitArgs: string[]) =>
    execFileSync("git", gitArgs, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 2 ** 26,
    });
  const changed = new Map<string, Set<string>>();
  let parted: string;
  let files: string[];
  try {
    parted = git("merge-base", ref, "HEAD").trim();
    // Uncommitted work counts too, so a local run cannot hide a code change.
    files = git("diff", "--name-only", parted)
      .split("\n")
      .filter((file) => file !== "");
  } catch (error) {
    const reason = error instanceof Error ? (error.message.split("\n")[1] ?? error.message) : "";
    return fail(1, `seam gate: cannot compare with ${ref}: ${reason.trim()}`);
  }
  const code = files.filter((file) => !file.startsWith(".seam/"));
  const [first] = code;
  if (first !== undefined) {
    return {
      changed,
      note: `This change also touches ${first}${code.length > 1 ? ` and ${code.length - 1} more outside .seam/` : ""}, so every failure blocks.`,
    };
  }
  for (const file of contractPaths(cwd)) {
    const head = loadContract(file);
    if (!head.ok || !contracts.some((contract) => contract.id === head.contract.id)) continue;
    const path = relative(cwd, file).replaceAll("\\", "/");
    if (!files.includes(path)) continue;
    let base: Contract | undefined;
    let existed = true;
    try {
      const before = validateContract(JSON.parse(git("show", `${parted}:${path}`)));
      // An old contract this code cannot read excuses nothing.
      if (!before.ok) continue;
      base = before.contract;
    } catch {
      existed = false;
    }
    if (!existed) {
      try {
        git("cat-file", "-e", `${parted}:${path}`);
        // It was there and could not be parsed. That excuses nothing either.
        continue;
      } catch {
        // The contract is new in this change.
      }
    }
    changed.set(head.contract.id, changedRequirements(base, head.contract));
  }
  return { changed };
}

function gateCommand(args: readonly string[], cwd: string): CliResult {
  const usage = "Usage: seam gate <bundle.json | dir> [--summary <file>] [--ahead-of <ref>]";
  let summary: string | undefined;
  let aheadOf: string | undefined;
  let positionals: string[];
  try {
    ({
      values: { summary, "ahead-of": aheadOf },
      positionals,
    } = parseArgs({
      args: [...args],
      options: { summary: { type: "string" }, "ahead-of": { type: "string" } },
      allowPositionals: true,
    }));
  } catch (error) {
    return fail(
      2,
      `seam gate: ${error instanceof Error ? error.message : "bad arguments"}\n${usage}`,
    );
  }
  const [given, ...extra] = positionals;
  if (given === undefined || extra.length > 0) return fail(2, usage);
  if (aheadOf !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(aheadOf))
    return fail(2, usage);

  let path = resolve(cwd, given);
  if (existsSync(path) && statSync(path).isDirectory()) {
    const newest = readdirSync(path)
      .filter((name) => /^[0-9]{8}T[0-9]{9}Z-.+\.json$/.test(name))
      .sort()
      .at(-1);
    if (newest === undefined) return fail(1, `seam gate: no bundle in ${given}`);
    path = resolve(path, newest);
  }
  const loaded = loadBundle(path);
  if (!loaded.ok) return printErrors(`seam gate: ${relative(cwd, path)}`, loaded.errors);

  // Exceptions come from the contracts in this checkout: the candidate ones, on a pull request.
  const contracts: Contract[] = [];
  for (const file of contractPaths(cwd)) {
    const contract = loadContract(file);
    if (!contract.ok) return printErrors(`seam gate: ${relative(cwd, file)}`, contract.errors);
    contracts.push(contract.contract);
  }

  const { bundle } = loaded;
  const ahead = aheadOf === undefined ? undefined : aheadOfCode(cwd, aheadOf, contracts);
  if (ahead !== undefined && "exitCode" in ahead) return ahead;
  const gate = gateBundle(bundle, contracts, ahead?.changed);
  if (summary !== undefined) appendFileSync(resolve(cwd, summary), gateMarkdown(bundle, gate));

  const row = (
    label: string,
    o: { scenario: string; requirement: string; expected: string; observed: string },
  ) =>
    `  ${label.padEnd(12)}  ${o.scenario}  ${o.requirement}  expected ${o.expected}  observed ${o.observed}`;
  const lines = [
    `${gate.clear ? "clear" : "blocked"}: ${gate.failed.length} failed, ${gate.passed.length} passed, ${gate.notChecked.length} scenarios not checked, ${gate.excepted.length} excepted, ${gate.needsPerson.length} need a person`,
    ...gate.failed.map((o) => row("fail", o)),
    ...gate.ahead.map((o) => row("ahead", o)),
    ...(gate.ahead.length > 0
      ? [
          "  The contract is ahead of the code: this change touches only signed files, and the rows marked ahead are requirements it changed. They do not block.",
        ]
      : []),
    ...(ahead?.note === undefined ? [] : [`  ${ahead.note}`]),
    ...gate.notChecked.map((n) => `  ${"not checked".padEnd(12)}  ${n.scenario}  ${n.reason}`),
    ...gate.excepted.map((e) => `${row("excepted", e.observation)}  reason: ${e.reason}`),
    ...gate.needsPerson.map((o) => row("needs-person", o)),
  ];
  return { exitCode: gate.clear ? 0 : 1, stdout: `${lines.join("\n")}\n`, stderr: "" };
}

/** Things the CLI reaches outside the repo for. Tests replace them. */
export interface CliDeps {
  github?: GitHubPort;
  /** The bot's GitHub, for `draft publish`. Tests pass a fake. */
  bot?: GitHubPort;
  /** Runs the model for `draft run`. Tests pass a stand-in. */
  model?: (options: ModelOptions) => Promise<ModelResult>;
  env?: NodeJS.ProcessEnv;
  /** Called once `seam serve` is listening. Resolving it stops the server. Tests use it. */
  serving?: (url: string) => Promise<void>;
}

/** The repo's GitHub, from its origin remote. The token never leaves this process. */
function githubFor(cwd: string): GitHubPort | undefined {
  const repo = checkoutRepo(cwd);
  if (repo === undefined) return undefined;
  const token = personToken();
  return createGitHubClient({ ...repo, ...(token ? { token } : {}) });
}

/** What the signatures policy reads from a checkout: contracts, owners, rules and a scan. */
interface PolicyBase {
  baseContracts: { path: string; contract: Contract }[];
  baseOwners: Owners | undefined;
  rules: Rule[];
  scan: Bundle | undefined;
}

/** Reads the policy's inputs from this checkout. In CI that is the base branch (INV-9). */
function policyBase(said: string, cwd: string): PolicyBase | CliResult {
  const baseContracts: { path: string; contract: Contract }[] = [];
  for (const file of contractPaths(cwd)) {
    const loaded = loadContract(file);
    const path = relative(cwd, file);
    if (!loaded.ok) return printErrors(`${said}: ${path}`, loaded.errors);
    baseContracts.push({ path, contract: loaded.contract });
  }
  const owners = loadOwners(resolve(cwd, OWNERS_PATH));
  if (!owners.ok) return printErrors(`${said}: ${OWNERS_PATH}`, owners.errors);
  const rules: Rule[] = [];
  for (const file of rulePaths(cwd)) {
    const loaded = loadRule(file);
    if (!loaded.ok) return printErrors(`${said}: ${relative(cwd, file)}`, loaded.errors);
    rules.push(loaded.rule);
  }
  return { baseContracts, baseOwners: owners.owners, rules, scan: deployedScan(cwd) };
}

/** The policy's answer for one pull request, with the rule checks scripts made for it. */
async function decide(
  github: GitHubPort,
  base: PolicyBase,
  number: number,
): Promise<{ pull: PullRequestDetail; result: SignaturesResult }> {
  const pull = await github.pullRequest(number);
  const { baseContracts, baseOwners, rules, scan } = base;
  const ruleBase = { ref: await github.defaultBranch(), contracts: baseContracts, rules, scan };
  const result = evaluate({
    baseContracts,
    baseOwners,
    ...pull,
    ...(await ruleInputs(github, ruleBase, pull)),
  });
  return { pull, result };
}

/** Merges one pull request as the bot, when a signed rule on this checkout covers it. */
async function delegateCommand(
  args: readonly string[],
  cwd: string,
  deps: CliDeps,
): Promise<CliResult> {
  const usage = "Usage: seam delegate --pr <number>";
  let pr: string | undefined;
  try {
    ({
      values: { pr },
    } = parseArgs({ args: [...args], options: { pr: { type: "string" } } }));
  } catch (error) {
    return fail(
      2,
      `seam delegate: ${error instanceof Error ? error.message : "bad arguments"}\n${usage}`,
    );
  }
  if (pr === undefined || !/^[1-9][0-9]*$/.test(pr)) return fail(2, usage);

  const base = policyBase("seam delegate", cwd);
  if ("exitCode" in base) return base;
  const env = deps.env ?? process.env;
  const bot = deps.bot ?? automationClient(checkoutRepo(cwd), env);
  if (bot === undefined) {
    return fail(
      1,
      "seam delegate: merging needs a GitHub origin remote and a bot's token in SEAM_BOT_TOKEN",
    );
  }
  try {
    const { pull, result } = await decide(bot, base, Number(pr));
    const agent = base.rules.find((rule) => rule.name === result.rule?.name)?.agent;
    const done = await mergeUnderRule(bot, pull, result, agent, cwd);
    if (done.status === "refused") {
      return fail(1, [`seam delegate: #${pr} was not merged`, ...done.reasons].join("\n  "));
    }
    return {
      exitCode: 0,
      stdout: `merged #${pr} as ${done.commit} under rule ${done.rule}, signed by ${done.signedBy.join(" and ")}\n`,
      stderr: "",
    };
  } catch (error) {
    return fail(1, `seam delegate: ${error instanceof Error ? error.message : "GitHub failed"}`);
  }
}

async function signaturesCommand(
  args: readonly string[],
  cwd: string,
  deps: CliDeps,
): Promise<CliResult> {
  const usage = "Usage: seam signatures [--pr <number>] [--post]";
  let values: { pr?: string; post?: boolean };
  try {
    ({ values } = parseArgs({
      args: [...args],
      options: { pr: { type: "string" }, post: { type: "boolean" } },
    }));
  } catch (error) {
    return fail(
      2,
      `seam signatures: ${error instanceof Error ? error.message : "bad arguments"}\n${usage}`,
    );
  }
  if (values.pr !== undefined && !/^[1-9][0-9]*$/.test(values.pr)) return fail(2, usage);

  const base = policyBase("seam signatures", cwd);
  if ("exitCode" in base) return base;

  const github = deps.github ?? githubFor(cwd);
  if (github === undefined) return fail(1, "seam signatures: no GitHub origin remote");

  const lines: string[] = [];
  const failures: string[] = [];
  let unsigned = 0;
  let numbers: number[];
  try {
    numbers =
      values.pr === undefined
        ? (await github.openPullRequests()).map((pull) => pull.number)
        : [Number(values.pr)];
  } catch (error) {
    return fail(1, `seam signatures: ${error instanceof Error ? error.message : "GitHub failed"}`);
  }
  // Each pull request is decided on its own, so one that GitHub fails on does not leave the
  // rest with an old status.
  for (const number of numbers) {
    try {
      const { pull, result } = await decide(github, base, number);
      if (!result.satisfied) unsigned += 1;
      const verdict = result.satisfied
        ? result.rule === undefined
          ? "satisfied"
          : `satisfied under rule ${result.rule.name}`
        : result.missingGroups.length > 0
          ? `missing ${result.missingGroups.join(", ")}`
          : "waiting for a person";
      lines.push(`#${number}  ${verdict}`, ...result.reasons.map((reason) => `  ${reason}`));
      if (values.post === true) {
        await github.setStatus(pull.headSha, {
          state: result.satisfied ? "success" : "failure",
          context: "seam/signatures",
          description: describeSignatures(result),
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "GitHub failed";
      failures.push(values.pr === undefined ? `#${number}: ${message}` : message);
    }
  }
  if (failures.length > 0) {
    return {
      exitCode: 1,
      stdout: lines.length === 0 ? "" : `${lines.join("\n")}\n`,
      stderr: `seam signatures: ${failures.join("\n")}\n`,
    };
  }
  // With --post the status carries the answer, so the command itself succeeds.
  const exitCode = values.post === true || unsigned === 0 ? 0 : 1;
  return { exitCode, stdout: lines.length === 0 ? "" : `${lines.join("\n")}\n`, stderr: "" };
}

/** The branch deployed scans are pushed to, and the folder on it that holds them. */
const BUNDLES_BRANCH = "seam-bundles";
const BUNDLES_PREFIX = "bundles/";

function pullCommand(args: readonly string[], cwd: string): CliResult {
  const usage = "Usage: seam pull [--remote <name>]";
  let remote: string | undefined;
  try {
    ({
      values: { remote },
    } = parseArgs({ args: [...args], options: { remote: { type: "string" } } }));
  } catch (error) {
    return fail(
      2,
      `seam pull: ${error instanceof Error ? error.message : "bad arguments"}\n${usage}`,
    );
  }
  const from = remote ?? "origin";
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(from)) return fail(2, usage);
  const ref = `refs/remotes/${from}/${BUNDLES_BRANCH}`;
  const gitBytes = (gitArgs: string[]) =>
    execFileSync("git", gitArgs, { cwd, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 2 ** 28 });

  let added = 0;
  let total = 0;
  try {
    gitBytes(["fetch", "--quiet", from, `+refs/heads/${BUNDLES_BRANCH}:${ref}`]);
    const listing = gitBytes(["ls-tree", "-r", "-z", "--name-only", ref, "--", BUNDLES_PREFIX]);
    for (const path of listing.toString("utf8").split("\0")) {
      if (!path.startsWith(BUNDLES_PREFIX)) continue;
      const destination = resolve(cwd, BUNDLES_DIR, path.slice(BUNDLES_PREFIX.length));
      if (path.endsWith(".json")) total += 1;
      // A bundle is immutable, so a file that is already here is never fetched again.
      if (existsSync(destination)) continue;
      mkdirSync(resolve(destination, ".."), { recursive: true });
      writeFileSync(destination, gitBytes(["show", `${ref}:${path}`]));
      if (path.endsWith(".json")) added += 1;
    }
  } catch (error) {
    const reason = error instanceof Error ? (error.message.split("\n")[1] ?? error.message) : "";
    return fail(1, `seam pull: cannot read ${BUNDLES_BRANCH} from ${from}: ${reason.trim()}`);
  }

  const result = rebuildIndex(resolve(cwd, DB_FILE), resolve(cwd, BUNDLES_DIR));
  if (!result.ok) return printErrors("seam pull", result.errors);
  return {
    exitCode: 0,
    stdout: `pulled ${added} new of ${total} bundles from ${from}/${BUNDLES_BRANCH}\nrebuilt ${DB_FILE}: ${result.bundles} bundles, ${result.observations} observations, ${result.findings} findings\n`,
    stderr: "",
  };
}

async function serveCommand(
  args: readonly string[],
  cwd: string,
  deps: CliDeps,
): Promise<CliResult> {
  const usage = "Usage: seam serve [--port <number>]";
  let port: string | undefined;
  try {
    ({
      values: { port },
    } = parseArgs({ args: [...args], options: { port: { type: "string" } } }));
  } catch (error) {
    return fail(
      2,
      `seam serve: ${error instanceof Error ? error.message : "bad arguments"}\n${usage}`,
    );
  }
  if (port !== undefined && !/^[0-9]{1,5}$/.test(port)) return fail(2, usage);

  // The token is read here and held by the GitHub port. It is never sent to a client.
  const github = deps.github ?? githubFor(cwd);
  let started: Awaited<ReturnType<typeof startServer>>;
  try {
    started = await startServer({
      root: cwd,
      port: port === undefined ? DEFAULT_PORT : Number(port),
      ...(github === undefined ? {} : { github }),
    });
  } catch (error) {
    return fail(1, `seam serve: ${error instanceof Error ? error.message : "could not start"}`);
  }
  if (deps.serving === undefined) {
    process.stdout.write(`seam is serving ${started.url}  (this machine only, Ctrl+C to stop)\n`);
    // Runs until the process is stopped.
    await new Promise<never>(() => {});
  }
  await deps.serving?.(started.url);
  await new Promise<void>((done) => started.server.close(() => done()));
  return { exitCode: 0, stdout: "", stderr: "" };
}

/** Writes the first `.seam/` folder from a Storybook. It never touches one that exists. */
async function initCommand(args: readonly string[], cwd: string): Promise<CliResult> {
  const usage =
    "Usage: seam init --storybook <folder | url> --owner <github login> [--tokens <file>]";
  let values: { storybook?: string; owner?: string; tokens?: string };
  try {
    ({ values } = parseArgs({
      args: [...args],
      options: {
        storybook: { type: "string" },
        owner: { type: "string" },
        tokens: { type: "string" },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    return fail(
      2,
      `seam init: ${error instanceof Error ? error.message : "bad arguments"}\n${usage}`,
    );
  }
  const { storybook, owner, tokens } = values;
  if (!storybook || !owner) return fail(2, usage);
  // Seam does not guess who answers for a project. A login is a person's, typed by a person.
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) {
    return fail(2, `seam init: "${owner}" is not a GitHub login.\n${usage}`);
  }
  if (existsSync(resolve(cwd, ".seam"))) {
    return fail(1, "seam init: this project already has a .seam folder. Nothing was written.");
  }
  if (tokens !== undefined && !existsSync(resolve(cwd, tokens))) {
    return fail(1, `seam init: there is no tokens file at ${tokens}.`);
  }

  const remote = /^https?:\/\//.test(storybook);
  const where = remote
    ? new URL("index.json", storybook.endsWith("/") ? storybook : `${storybook}/`).href
    : resolve(cwd, storybook, "index.json");
  let plan: ReturnType<typeof starter>;
  try {
    const index = remote ? await fetchJson(where) : JSON.parse(readFileSync(where, "utf8"));
    plan = starter(stories(index), owner, tokens);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unreadable";
    return fail(1, `seam init: cannot use ${where}: ${message}\nNothing was written.`);
  }
  for (const [path, value] of plan.files) {
    mkdirSync(dirname(resolve(cwd, path)), { recursive: true });
    writeFileSync(resolve(cwd, path), `${JSON.stringify(value, null, 2)}\n`);
  }
  const checked = validate([], cwd);
  if (checked.exitCode !== 0) return checked;

  const address = remote
    ? storybook.replace(/\/$/, "")
    : "<the address your Storybook is served at>";
  return {
    exitCode: 0,
    stdout: [
      `Wrote ${plan.contracts} agreements and ${plan.scenarios} scenarios under .seam/, owned by ${owner}.`,
      "Each agreement asks one thing so far: that an automated accessibility check finds nothing.",
      "",
      "Next:",
      "  1. Commit .seam/.",
      `  2. seam scan --target ${address} --build $(git rev-parse HEAD) --out seam-bundles`,
      "  3. seam index rebuild",
      "  4. seam serve",
      "",
    ].join("\n"),
    stderr: "",
  };
}

function indexRebuild(args: readonly string[], cwd: string): CliResult {
  const usage = "Usage: seam index rebuild [--bundles <dir>]";
  let bundles: string | undefined;
  try {
    ({
      values: { bundles },
    } = parseArgs({ args: [...args], options: { bundles: { type: "string" } } }));
  } catch (error) {
    return fail(
      2,
      `seam index rebuild: ${error instanceof Error ? error.message : "bad arguments"}\n${usage}`,
    );
  }
  const result = rebuildIndex(resolve(cwd, DB_FILE), resolve(cwd, bundles ?? BUNDLES_DIR));
  if (!result.ok) return printErrors("seam index rebuild", result.errors);
  return {
    exitCode: 0,
    stdout: `rebuilt ${DB_FILE}: ${result.bundles} bundles, ${result.observations} observations, ${result.findings} findings\n`,
    stderr: "",
  };
}

async function findingsCommand(
  args: readonly string[],
  cwd: string,
  deps: CliDeps,
): Promise<CliResult> {
  const usage = "Usage: seam findings [--json] [--offline]";
  let values: { json?: boolean; offline?: boolean };
  try {
    ({ values } = parseArgs({
      args: [...args],
      options: { json: { type: "boolean" }, offline: { type: "boolean" } },
    }));
  } catch (error) {
    return fail(
      2,
      `seam findings: ${error instanceof Error ? error.message : "bad arguments"}\n${usage}`,
    );
  }

  const source = values.offline === true ? "offline" : (deps.github ?? githubFor(cwd));
  const read = await readFindings(cwd, source);
  if (!read.ok) {
    const where = read.where === "" ? "" : `: ${relative(cwd, resolve(cwd, read.where))}`;
    return printErrors(`seam findings${where}`, read.errors);
  }
  const { bundles, latestScan, github, findings } = read.state;

  if (values.json === true) {
    const body = { bundles, latestScan: latestScan ?? null, github, findings };
    return { exitCode: 0, stdout: `${JSON.stringify(body, null, 2)}\n`, stderr: "" };
  }

  const states = ["open", "change-pending", "excepted", "dismissed", "verified"] as const;
  const tally = states
    .map((state) => [state, findings.filter((f) => f.state === state).length] as const)
    .filter(([, n]) => n > 0)
    .map(([state, n]) => `${n} ${state}`);
  const line = (f: Finding) =>
    [
      `${f.state.padEnd(14)}  ${f.key}`,
      `expected ${f.failed.expected}`,
      `observed ${f.failed.observed}`,
      ...(f.pullRequest === undefined ? [] : [`pull request #${f.pullRequest.number}`]),
      ...(f.reason === undefined ? [] : [`reason: ${f.reason}`]),
    ].join("  ");
  const lines = [
    `${findings.length} findings${tally.length > 0 ? `: ${tally.join(", ")}` : ""}`,
    latestScan === undefined
      ? "no scans indexed"
      : `latest scan ${latestScan.run}  build ${latestScan.build.slice(0, 7)}  scenarios checked ${latestScan.checked.length}, not checked ${latestScan.notChecked.length}  (${bundles} bundles)`,
    github.status === "ok"
      ? "github: ok"
      : `github: ${github.status}${"reason" in github ? ` (${github.reason})` : ""}; no finding can read change-pending`,
    ...findings.map(line),
  ];
  return { exitCode: 0, stdout: `${lines.join("\n")}\n`, stderr: "" };
}

/** Runs the CLI on already-split arguments and returns what to print. */
const KEY = /^[a-z0-9-]+(\/[A-Za-z0-9._-]+){3}$/;

/**
 * Reads commit messages from the checkout: the build's commit, then whatever it merged. A
 * merge commit's own message is only the pull request's title, and the reason for a change
 * is in the commits behind it.
 */
const commitMessagesIn = (cwd: string) => (sha: string) => {
  try {
    const git = (...range: string[]) =>
      execFileSync("git", ["log", "-n", "21", "--format=%B%x1e", ...range], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      })
        .split("\x1e")
        .map((message) => message.trim())
        .filter((message) => message !== "");
    try {
      return git(`${sha}^1..${sha}`);
    } catch {
      // A commit with no parent.
      return git("-1", sha);
    }
  } catch {
    // The commit is not in this checkout. The model is told there is no message.
    return undefined;
  }
};

/**
 * Contract to code. `run` lets a coding agent edit a copy of this commit and writes down
 * every file that differs. `check` and `publish` judge that record with no model: a change
 * under `.seam/` or outside the contract's code and stylesheets is refused before anything
 * is opened. `status` says where each attempt stands, from the scan's check on it.
 */
async function implementCommand(
  args: readonly string[],
  cwd: string,
  deps: CliDeps,
): Promise<CliResult> {
  const usage =
    "Usage: seam implement input <finding> | run <finding> --out <file> | check <finding> <file> | publish <finding> <file> | status <finding>";
  const env = deps.env ?? process.env;
  const [action, key, ...rest] = args;
  if (key === undefined || !KEY.test(key)) return fail(2, usage);
  const said = `seam implement ${action}`;

  if (action === "status") {
    if (rest.length > 0) return fail(2, usage);
    const github = deps.github ?? githubFor(cwd);
    if (github === undefined) return fail(1, `${said}: needs a GitHub origin remote`);
    const read = await readFindings(cwd, github);
    if (!read.ok) return printErrors(said, read.errors);
    const finding = read.state.findings.find((each) => each.key === key);
    if (finding === undefined) return fail(1, `${said}: no finding "${key}"`);
    try {
      const statuses = await attemptStatuses(github, cwd, finding);
      const lines = statuses.map(
        (each) => `attempt ${each.attempt}  #${each.number}  ${each.verdict}: ${each.detail}`,
      );
      return {
        // A failed attempt is a failure of this command too, so a script cannot miss it.
        exitCode: statuses.some((each) => each.verdict === "failed") ? 1 : 0,
        stdout: `finding ${finding.key} is ${finding.state}\n${lines.length === 0 ? "no attempts in this failing streak" : lines.join("\n")}\n`,
        stderr: "",
      };
    } catch (error) {
      return fail(1, `${said}: ${error instanceof Error ? error.message : "GitHub failed"}`);
    }
  }

  const head = headCommit(cwd);
  if (head === undefined) return fail(1, `${said}: not inside a git commit`);

  if (action === "input" || action === "run") {
    const built = await buildImplementInput(cwd, key, commitMessagesIn(cwd));
    if (!built.ok) return printErrors(said, built.errors);
    if (action === "input") {
      if (rest.length > 0) return fail(2, usage);
      return { exitCode: 0, stdout: `${JSON.stringify(built.input, null, 2)}\n`, stderr: "" };
    }
    if (rest.length !== 2 || rest[0] !== "--out" || rest[1] === undefined) return fail(2, usage);
    // Two copies of the commit: one for the agent to edit, one to compare it with.
    const before = copyOfCommit(cwd, head);
    const workdir = copyOfCommit(cwd, head);
    try {
      const shown = `agent environment, values masked:\n${maskedEnv(modelEnv(env))}\n`;
      const result = await (deps.model ?? runModel)({
        root: cwd,
        agentDir: IMPLEMENT_AGENT_DIR,
        input: built.input,
        env,
        workdir,
      });
      if (!result.ok) return { exitCode: 1, stdout: shown, stderr: `${said}: ${result.message}\n` };
      const changes = collectChanges(before, workdir);
      const record: ChangeSet = {
        findingKey: key,
        base: head,
        failedRun: built.input.finding.lastFailedRun,
        contractRevision: built.input.contract.revision,
        answer: result.output,
        ...changes,
      };
      try {
        writeFileSync(resolve(cwd, rest[1]), `${JSON.stringify(record, null, 2)}\n`);
      } catch {
        return fail(1, `${said}: cannot write ${rest[1]}`);
      }
      const touched = [...changes.files.map((file) => file.path), ...changes.removed];
      return {
        exitCode: 0,
        stdout: `${shown}wrote ${rest[1]} (model ${result.model}${result.costUsd === undefined ? "" : `, about ${result.costUsd.toFixed(3)} USD`})\nfiles that differ: ${touched.length === 0 ? "none" : touched.join(", ")}\nIt is unchecked until \`seam implement check\` passes.\n`,
        stderr: "",
      };
    } finally {
      rmSync(before, { recursive: true, force: true });
      rmSync(workdir, { recursive: true, force: true });
    }
  }

  if (action !== "check" && action !== "publish") return fail(2, usage);
  const [file, ...extra] = rest;
  if (file === undefined || extra.length > 0) return fail(2, usage);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(resolve(cwd, file), "utf8"));
  } catch {
    return fail(1, `${said}: ${file} is not readable JSON`);
  }
  // Compare against the exact commit handed to the agent, even in a dirty checkout.
  const checked = checkChange(cwd, key, head, value, (path) => {
    try {
      return execFileSync("git", ["show", `${head}:${path}`], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      return undefined;
    }
  });
  if (!checked.ok) return printErrors(said, checked.errors);
  const { answer, files } = checked;
  // The agent's words are printed as its claim. Nothing here says the finding is fixed.
  const claim = `The agent says: ${answer.summary.trim()}`;
  if (answer.outcome !== "changed") {
    const why =
      answer.outcome === "out-of-reach"
        ? `out of reach. The agent places the cause in ${answer.causeFile}, which is outside this contract's code and stylesheets.`
        : "the agent could not fix it.";
    return {
      exitCode: 0,
      stdout: `${action === "check" ? "ok    " : ""}no pull request: ${why}\n${claim}\n`,
      stderr: "",
    };
  }
  const where = files.map((each) => each.path).join(", ");
  if (action === "check") {
    return { exitCode: 0, stdout: `ok    changes ${where}\n${claim}\n`, stderr: "" };
  }

  const bot = deps.bot ?? automationClient(checkoutRepo(cwd), env);
  if (bot === undefined) {
    return fail(
      1,
      `${said}: publishing needs a GitHub origin remote and a bot's token in SEAM_BOT_TOKEN`,
    );
  }
  try {
    const published = await publishChange(bot, cwd, head, checked);
    if (published.kind === "pending") {
      return {
        exitCode: 0,
        stdout: `no new pull request: #${published.pullRequest.number} is open and already names this finding. ${published.pullRequest.url}\n`,
        stderr: "",
      };
    }
    if (published.kind === "attempts-used") {
      const earlier = published.attempts.map((each) => `#${each.number}`).join(" and ");
      return fail(
        1,
        `${said}: both attempts for this finding are used (${earlier}). A person takes it from here.`,
      );
    }
    return {
      exitCode: 0,
      stdout: `opened #${published.pullRequest.number} ${published.pullRequest.url}\nattempt ${published.attempt} of ${ATTEMPT_LIMIT}, changing ${where}\nThe scan on it decides whether it works.\n`,
      stderr:
        published.unlabelled === undefined
          ? ""
          : `${said}: the label could not be added: ${published.unlabelled}\n`,
    };
  } catch (error) {
    return fail(1, `${said}: ${error instanceof Error ? error.message : "GitHub failed"}`);
  }
}

async function draftCommand(
  args: readonly string[],
  cwd: string,
  deps: CliDeps,
): Promise<CliResult> {
  const usage =
    "Usage: seam draft input <finding> | run <finding> --out <file> | check <finding> <file> | publish <finding> <file>";
  const env = deps.env ?? process.env;
  if (args[0] === "eval") {
    const runs = args[1] === "--runs" && /^[1-9]$/.test(args[2] ?? "") ? Number(args[2]) : 1;
    if (
      args.length !== (args[1] === undefined ? 1 : 3) ||
      (args[1] !== undefined && args[1] !== "--runs")
    ) {
      return fail(2, "Usage: seam draft eval [--runs <1-9>]");
    }
    const outcomes = await runEvals(cwd, deps.model ?? runModel, runs, env);
    return {
      exitCode: outcomes.every((outcome) => outcome.passed) ? 0 : 1,
      stdout: evalReport(outcomes),
      stderr: "",
    };
  }
  const [action, key, ...rest] = args;
  if (key === undefined || !KEY.test(key)) return fail(2, usage);

  if (action === "input" || action === "run") {
    const built = await buildDraftInput(cwd, key, commitMessagesIn(cwd));
    if (!built.ok) return printErrors(`seam draft ${action}`, built.errors);
    if (action === "input") {
      if (rest.length > 0) return fail(2, usage);
      return { exitCode: 0, stdout: `${JSON.stringify(built.input, null, 2)}\n`, stderr: "" };
    }
    if (rest.length !== 2 || rest[0] !== "--out" || rest[1] === undefined) return fail(2, usage);
    // Printed before the run, so the log shows what the model's process was given.
    const shown = `model environment, values masked:\n${maskedEnv(modelEnv(env))}\n`;
    const result = await (deps.model ?? runModel)({
      root: cwd,
      agentDir: AGENT_DIR,
      input: built.input,
      env,
    });
    if (!result.ok)
      return { exitCode: 1, stdout: shown, stderr: `seam draft run: ${result.message}\n` };
    try {
      writeFileSync(resolve(cwd, rest[1]), `${JSON.stringify(result.output, null, 2)}\n`);
    } catch {
      return fail(1, `seam draft run: cannot write ${rest[1]}`);
    }
    return {
      exitCode: 0,
      stdout: `${shown}wrote ${rest[1]} (model ${result.model}${result.costUsd === undefined ? "" : `, about ${result.costUsd.toFixed(3)} USD`})\nIt is unchecked until \`seam draft check\` passes.\n`,
      stderr: "",
    };
  }

  if (action !== "check" && action !== "publish") return fail(2, usage);
  const [file, ...extra] = rest;
  if (file === undefined || extra.length > 0) return fail(2, usage);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(resolve(cwd, file), "utf8"));
  } catch {
    return fail(1, `seam draft ${action}: ${file} is not readable JSON`);
  }
  const checked = checkDraft(cwd, key, value);
  if (!checked.ok) return printErrors(`seam draft ${action}`, checked.errors);
  const { draft, proposal } = checked;
  const verdict = `${draft.kind}, confidence ${draft.confidence}: ${draft.summary}`;
  if (action === "check") return { exitCode: 0, stdout: `ok    ${verdict}\n`, stderr: "" };

  const body = draftBody(cwd, draft, checkoutRepo(cwd));
  if (proposal === undefined) {
    // Nothing in the contract changes, so there is nothing for a pull request to hold.
    return {
      exitCode: 0,
      stdout: `no pull request: a ${draft.kind} draft changes no signed file.\n\n${body}\n`,
      stderr: "",
    };
  }
  const bot = deps.bot ?? automationClient(checkoutRepo(cwd), env);
  if (bot === undefined) {
    return fail(
      1,
      "seam draft publish: publishing needs a GitHub origin remote and a bot's token in SEAM_BOT_TOKEN",
    );
  }
  try {
    const published = await publishDraft(bot, cwd, proposal, key, {
      describe: body,
      labels: ["seam-proposal"],
    });
    return {
      exitCode: 0,
      stdout: `${published.reused ? "already open" : "opened"} #${published.pullRequest.number} ${published.pullRequest.url}\n${published.unlabelled === undefined ? "" : `not labelled: ${published.unlabelled}\n`}`,
      stderr: "",
    };
  } catch (error) {
    return fail(
      1,
      `seam draft publish: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}

/**
 * Intent to contract. `run` writes one file holding the person's sentence and the model's
 * answer, so the later steps judge and describe the same sentence the model was given.
 */
async function intentCommand(
  args: readonly string[],
  cwd: string,
  deps: CliDeps,
): Promise<CliResult> {
  const usage =
    'Usage: seam intent input <component> "<sentence>" | run <component> "<sentence>" --out <file> | check <component> <file> | publish <component> <file>';
  const env = deps.env ?? process.env;
  if (args[0] === "eval") {
    const runs = args[1] === "--runs" && /^[1-9]$/.test(args[2] ?? "") ? Number(args[2]) : 1;
    if (
      args.length !== (args[1] === undefined ? 1 : 3) ||
      (args[1] !== undefined && args[1] !== "--runs")
    ) {
      return fail(2, "Usage: seam intent eval [--runs <1-9>]");
    }
    const outcomes = await runIntentEvals(cwd, deps.model ?? runModel, runs, env);
    return {
      exitCode: outcomes.every((outcome) => outcome.passed) ? 0 : 1,
      stdout: evalReport(outcomes),
      stderr: "",
    };
  }
  const [action, component, ...rest] = args;
  if (component === undefined || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(component)) {
    return fail(2, usage);
  }

  if (action === "input" || action === "run") {
    const [sentence, ...more] = rest;
    if (sentence === undefined) return fail(2, usage);
    const built = buildIntentInput(cwd, component, sentence);
    if (!built.ok) return printErrors(`seam intent ${action}`, built.errors);
    if (action === "input") {
      if (more.length > 0) return fail(2, usage);
      return { exitCode: 0, stdout: `${JSON.stringify(built.input, null, 2)}\n`, stderr: "" };
    }
    if (more.length !== 2 || more[0] !== "--out" || more[1] === undefined) return fail(2, usage);
    const shown = `model environment, values masked:\n${maskedEnv(modelEnv(env))}\n`;
    const result = await (deps.model ?? runModel)({
      root: cwd,
      agentDir: INTENT_AGENT_DIR,
      input: built.input,
      env,
    });
    if (!result.ok) {
      return { exitCode: 1, stdout: shown, stderr: `seam intent run: ${result.message}\n` };
    }
    try {
      writeFileSync(
        resolve(cwd, more[1]),
        `${JSON.stringify({ intent: built.input.intent, answer: result.output }, null, 2)}\n`,
      );
    } catch {
      return fail(1, `seam intent run: cannot write ${more[1]}`);
    }
    return {
      exitCode: 0,
      stdout: `${shown}wrote ${more[1]} (model ${result.model}${result.costUsd === undefined ? "" : `, about ${result.costUsd.toFixed(3)} USD`})\nIt is unchecked until \`seam intent check\` passes.\n`,
      stderr: "",
    };
  }

  if (action !== "check" && action !== "publish") return fail(2, usage);
  const [file, ...extra] = rest;
  if (file === undefined || extra.length > 0) return fail(2, usage);
  let saved: unknown;
  try {
    saved = JSON.parse(readFileSync(resolve(cwd, file), "utf8"));
  } catch {
    return fail(1, `seam intent ${action}: ${file} is not readable JSON`);
  }
  if (!isRecord(saved) || typeof saved.intent !== "string") {
    return fail(1, `seam intent ${action}: ${file} does not hold an intent and an answer`);
  }
  // The sentence is judged again here, so a file edited by hand gets the same limits.
  const built = buildIntentInput(cwd, component, saved.intent);
  if (!built.ok) return printErrors(`seam intent ${action}`, built.errors);
  const checked = checkIntent(cwd, component, saved.answer);
  if (!checked.ok) return printErrors(`seam intent ${action}`, checked.errors);
  const { answer, proposal, before, after } = checked;
  const verdict =
    after !== undefined && answer.outcome === "requirement"
      ? `${before === undefined ? "adds" : "changes"} ${after.id} (${after.kind})`
      : answer.outcome === "already-covered"
        ? `already covered by ${answer.coveredBy}`
        : "no kind fits";
  if (action === "check") {
    return { exitCode: 0, stdout: `ok    ${verdict}: ${answer.restatement}\n`, stderr: "" };
  }

  const body = intentBody(built.input.intent, checked, built.input.contract, built.input.tokens);
  if (proposal === undefined) {
    // Nothing is proposed, so there is nothing for a pull request to hold.
    return { exitCode: 0, stdout: `no pull request: ${verdict}.\n\n${body}\n`, stderr: "" };
  }
  const bot = deps.bot ?? automationClient(checkoutRepo(cwd), env);
  if (bot === undefined) {
    return fail(
      1,
      "seam intent publish: publishing needs a GitHub origin remote and a bot's token in SEAM_BOT_TOKEN",
    );
  }
  try {
    const published = await publishDraft(bot, cwd, proposal, undefined, {
      describe: body,
      labels: ["seam-proposal"],
    });
    return {
      exitCode: 0,
      stdout: `opened #${published.pullRequest.number} ${published.pullRequest.url}\n${published.unlabelled === undefined ? "" : `not labelled: ${published.unlabelled}\n`}`,
      stderr: "",
    };
  } catch (error) {
    return fail(
      1,
      `seam intent publish: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}

export async function run(
  args: readonly string[],
  cwd: string = process.cwd(),
  deps: CliDeps = {},
): Promise<CliResult> {
  const [first, ...rest] = args;
  if (first === "--version") {
    return { exitCode: 0, stdout: `${version}\n`, stderr: "" };
  }
  if (first === undefined || first === "--help") {
    return { exitCode: 0, stdout: USAGE, stderr: "" };
  }
  if (first === "research") {
    const [action, file] = rest;
    if (action !== "report" || !file || rest.length !== 2)
      return fail(2, "Usage: seam research report <file>");
    let input: unknown;
    try {
      input = JSON.parse(readFileSync(resolve(cwd, file), "utf8"));
    } catch {
      return fail(1, "Cannot read pilot JSON. Check the file and syntax.");
    }
    const report = researchReport(input);
    if ("error" in report) return fail(1, report.error);
    return { exitCode: 0, stdout: JSON.stringify(report, null, 2) + "\n", stderr: "" };
  }
  if (first === "init") {
    return initCommand(rest, cwd);
  }
  if (first === "validate") {
    return validate(rest, cwd);
  }
  if (first === "scan") {
    return scanCommand(rest, cwd);
  }
  if (first === "serve") {
    return serveCommand(rest, cwd, deps);
  }
  if (first === "pull") {
    return pullCommand(rest, cwd);
  }
  if (first === "signatures") {
    return signaturesCommand(rest, cwd, deps);
  }
  if (first === "delegate") {
    return delegateCommand(rest, cwd, deps);
  }
  if (first === "gate") {
    return gateCommand(rest, cwd);
  }
  if (first === "index" && rest[0] === "rebuild") {
    return indexRebuild(rest.slice(1), cwd);
  }
  if (first === "findings") {
    return findingsCommand(rest, cwd, deps);
  }
  if (first === "intent") {
    return intentCommand(rest, cwd, deps);
  }
  if (first === "implement") {
    return implementCommand(rest, cwd, deps);
  }
  if (first === "draft") {
    return draftCommand(rest, cwd, deps);
  }
  if (first === "tokens" && rest[0] === "resolve") {
    return tokensResolve(rest.slice(1), cwd);
  }
  return fail(2, `seam: unknown command "${args.join(" ")}"\n\n${USAGE}`.trimEnd());
}
