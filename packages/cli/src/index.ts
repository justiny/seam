// @seam/cli: the seam command.

import { execFileSync } from "node:child_process";
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  contractPaths,
  loadContract,
  loadTokens,
  resolveToken,
  type ValidationError,
  validateWorkspace,
} from "@seam/core";
import { renderScenarios, scan, writeBundle } from "@seam/scanner";
import manifest from "../package.json" with { type: "json" };

export const version: string = manifest.version;

const USAGE = `Usage: seam <command>

Commands:
  validate [file...]            Validate the scenario list and contracts, and check that each
                                scenario and token a contract names exists. With no files,
                                every .seam/contracts/*.json
  scan --target <url> --out <dir>
                                Scan a running build and write one bundle to <dir>.
      [--runner <name>]         Defaults to hosted on GitHub Actions, otherwise local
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
  const usage = "Usage: seam scan --target <url> --out <dir> [--runner <name>]";
  let values: { target?: string; out?: string; runner?: string };
  try {
    ({ values } = parseArgs({
      args: [...args],
      options: { target: { type: "string" }, out: { type: "string" }, runner: { type: "string" } },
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

  const result = await scan({
    root: cwd,
    target,
    runner,
    time: new Date(),
    commit,
    fetchJson,
    render: renderScenarios,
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
    `build ${bundle.inputs.build.slice(0, 7)}  scenarios checked ${bundle.coverage.checked.length}, not checked ${bundle.coverage.notChecked.length}  observations failed ${count("fail")}, passed ${count("pass")}`,
    ...bundle.coverage.notChecked.map(
      (entry) => `  not checked  ${entry.scenario}  ${entry.reason}`,
    ),
    ...bundle.observations.map((o) =>
      [
        `  ${o.outcome.padEnd(4)}  ${o.scenario}  ${o.requirement}`,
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

/** Runs the CLI on already-split arguments and returns what to print. Only `scan` writes a file. */
export async function run(
  args: readonly string[],
  cwd: string = process.cwd(),
): Promise<CliResult> {
  const [first, ...rest] = args;
  if (first === "--version") {
    return { exitCode: 0, stdout: `${version}\n`, stderr: "" };
  }
  if (first === undefined || first === "--help") {
    return { exitCode: 0, stdout: USAGE, stderr: "" };
  }
  if (first === "validate") {
    return validate(rest, cwd);
  }
  if (first === "scan") {
    return scanCommand(rest, cwd);
  }
  if (first === "tokens" && rest[0] === "resolve") {
    return tokensResolve(rest.slice(1), cwd);
  }
  return fail(2, `seam: unknown command "${args.join(" ")}"\n\n${USAGE}`.trimEnd());
}
