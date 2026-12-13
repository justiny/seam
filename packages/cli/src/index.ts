// @seam/cli: the seam command.

import manifest from "../package.json" with { type: "json" };

export const version: string = manifest.version;

const USAGE = `Usage: seam <command>

Options:
  --version  Print the version
  --help     Print this help
`;

export interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** Runs the CLI on already-split arguments and returns what to print. It does no I/O. */
export function run(args: readonly string[]): CliResult {
  const [first] = args;
  if (first === "--version") {
    return { exitCode: 0, stdout: `${version}\n`, stderr: "" };
  }
  if (first === undefined || first === "--help") {
    return { exitCode: 0, stdout: USAGE, stderr: "" };
  }
  return { exitCode: 2, stdout: "", stderr: `seam: unknown command "${first}"\n\n${USAGE}` };
}
