// @seam/cli: the seam command.

import { existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { loadContract } from "@seam/core";
import manifest from "../package.json" with { type: "json" };

export const version: string = manifest.version;

const USAGE = `Usage: seam <command>

Commands:
  validate [file...]  Validate contracts. With no files, every .seam/contracts/*.json

Options:
  --version  Print the version
  --help     Print this help
`;

export interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function contractFiles(cwd: string): string[] {
  const directory = join(cwd, ".seam", "contracts");
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => join(directory, name));
}

function validate(files: readonly string[], cwd: string): CliResult {
  const paths = files.length > 0 ? files.map((file) => join(cwd, file)) : contractFiles(cwd);
  if (paths.length === 0) {
    return { exitCode: 1, stdout: "", stderr: "seam validate: no contracts in .seam/contracts\n" };
  }

  const lines: string[] = [];
  let failed = 0;
  for (const path of paths) {
    const name = relative(cwd, path);
    const result = loadContract(path);
    if (result.ok) {
      const { id, revision, requirements } = result.contract;
      lines.push(`ok    ${name}  ${id} revision ${revision}, ${requirements.length} requirements`);
      continue;
    }
    failed += 1;
    lines.push(`fail  ${name}`);
    for (const error of result.errors) {
      lines.push(`      ${error.code}  ${error.pointer || "(file)"}  ${error.message}`);
    }
  }
  lines.push(`${paths.length - failed} valid, ${failed} invalid`);
  return { exitCode: failed === 0 ? 0 : 1, stdout: `${lines.join("\n")}\n`, stderr: "" };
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
  return { exitCode: 2, stdout: "", stderr: `seam: unknown command "${first}"\n\n${USAGE}` };
}
