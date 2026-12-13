// @seam/cli: the seam command.

import { resolve } from "node:path";
import {
  contractPaths,
  loadContract,
  loadTokens,
  resolveToken,
  validateWorkspace,
} from "@seam/core";
import manifest from "../package.json" with { type: "json" };

export const version: string = manifest.version;

const USAGE = `Usage: seam <command>

Commands:
  validate [file...]            Validate the scenario list and contracts, and check that each
                                scenario and token a contract names exists. With no files,
                                every .seam/contracts/*.json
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

/** Runs the CLI on already-split arguments and returns what to print. It never writes. */
export function run(args: readonly string[], cwd: string = process.cwd()): CliResult {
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
  if (first === "tokens" && rest[0] === "resolve") {
    return tokensResolve(rest.slice(1), cwd);
  }
  return fail(2, `seam: unknown command "${args.join(" ")}"\n\n${USAGE}`.trimEnd());
}
