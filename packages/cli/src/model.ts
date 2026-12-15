// Runs the model for one agent folder: Claude Code in headless mode, with no tools, in an
// empty folder, with an environment that holds its own sign-in and nothing for GitHub
// (INV-1). The model sees the prompt and the input. It can do nothing but answer.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isRecord } from "@seam/core";

/** The model a run uses unless SEAM_DRAFT_MODEL names another. */
export const DEFAULT_MODEL = "claude-opus-5-5";

/**
 * The only variables the model's process receives. Two are for finding the program and its
 * sign-in on a person's machine; one is the subscription token a CI job is given. Nothing
 * here is a GitHub credential, and nothing else is passed on.
 */
export const MODEL_ENV = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "TMPDIR",
  "LANG",
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_CODE_OAUTH_TOKEN",
] as const;

export function modelEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const name of MODEL_ENV) {
    const value = env[name];
    if (value !== undefined && value !== "") kept[name] = value;
  }
  return kept;
}

/** The environment's names with every value masked, for a log. */
export function maskedEnv(env: Record<string, string>): string {
  return Object.keys(env)
    .sort()
    .map((name) => `${name}=***`)
    .join("\n");
}

/**
 * Settings for a run that may edit files. Claude Code's file tools then refuse any path
 * outside the folder the run started in, in every permission mode. Read from its docs.
 */
export const WRITABLE_SETTINGS = {
  permissions: {
    blockReadsOutsideWorkingDirectories: true,
    blockWritesOutsideWorkingDirectories: true,
  },
};

/**
 * The command line for one run. Every flag here was read from `claude --help` or its docs.
 * A writable run is a coding agent: its edits inside its folder are accepted, and it gets
 * more turns. Which tools it has is still the agent folder's allowlist.
 */
export function modelArgs(agentDir: string, model: string, writable = false): string[] {
  const tools: unknown = JSON.parse(readFileSync(join(agentDir, "tools.json"), "utf8"));
  const allowed = isRecord(tools) && Array.isArray(tools.allowed) ? tools.allowed : undefined;
  if (allowed === undefined || !allowed.every((name) => typeof name === "string")) {
    throw new Error("tools.json must hold an `allowed` list of tool names");
  }
  const schema: unknown = JSON.parse(readFileSync(join(agentDir, "output.schema.json"), "utf8"));
  if (!isRecord(schema)) throw new Error("output.schema.json is not an object");
  const { $schema: _, title: __, ...plain } = schema;
  return [
    "--print",
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(plain),
    "--system-prompt",
    readFileSync(join(agentDir, "prompt.md"), "utf8"),
    // The allowlist. An empty one means no built-in tools at all.
    "--tools",
    allowed.join(","),
    // No MCP servers, no user or project settings, no skills or commands, no saved session.
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--disable-slash-commands",
    "--no-session-persistence",
    ...(writable
      ? [
          // Edits inside the run's own folder are accepted. Nothing outside it can be read
          // or written, and anything else that would ask for permission is denied.
          "--permission-mode",
          "acceptEdits",
          "--settings",
          JSON.stringify(WRITABLE_SETTINGS),
          "--max-turns",
          "40",
        ]
      : [
          // Anything that would ask for permission is denied.
          "--permission-mode",
          "dontAsk",
          "--max-turns",
          "4",
        ]),
    "--model",
    model,
  ];
}

export type ModelResult =
  | { ok: true; output: unknown; model: string; costUsd: number | undefined }
  | { ok: false; message: string };

export interface ModelOptions {
  /** The checkout. The agent folder is read from it. */
  root: string;
  agentDir: string;
  /** What the model reads, sent as the user message. */
  input: unknown;
  env?: NodeJS.ProcessEnv;
  /** The program to run. Tests replace it. */
  command?: string;
  /**
   * A folder the run may read and edit: a copy of the checkout, made by the caller. When it
   * is absent the run gets an empty folder and can edit nothing.
   */
  workdir?: string;
}

export function runModel(options: ModelOptions): Promise<ModelResult> {
  const source = options.env ?? process.env;
  const model = source.SEAM_DRAFT_MODEL || DEFAULT_MODEL;
  let args: string[];
  try {
    args = modelArgs(resolve(options.root, options.agentDir), model, options.workdir !== undefined);
  } catch (error) {
    return Promise.resolve({
      ok: false,
      message: error instanceof Error ? error.message : "the agent folder could not be read",
    });
  }
  // An empty folder: there is no checkout for the model to read, and no project files to load.
  const cwd = options.workdir ?? mkdtempSync(join(tmpdir(), "seam-model-"));
  return new Promise((done) => {
    const child = spawn(options.command ?? "claude", args, {
      cwd,
      env: modelEnv(source),
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    const finish = (result: ModelResult) => {
      // A caller's folder holds the run's edits, and is the caller's to remove.
      if (options.workdir === undefined) rmSync(cwd, { recursive: true, force: true });
      done(result);
    };
    child.on("error", (error) =>
      finish({ ok: false, message: `cannot run the model: ${error.message}` }),
    );
    child.on("close", (code) => {
      let result: unknown;
      try {
        result = JSON.parse(stdout);
      } catch {
        return finish({
          ok: false,
          message: `the model run did not return JSON (exit ${code}): ${stderr.trim().slice(0, 300)}`,
        });
      }
      if (!isRecord(result) || result.is_error === true || result.subtype !== "success") {
        const why = isRecord(result) && typeof result.result === "string" ? result.result : "";
        return finish({ ok: false, message: `the model run failed: ${why.slice(0, 300)}` });
      }
      if (result.structured_output === undefined) {
        return finish({ ok: false, message: "the model returned nothing that fits the schema" });
      }
      finish({
        ok: true,
        output: result.structured_output,
        model,
        costUsd: typeof result.total_cost_usd === "number" ? result.total_cost_usd : undefined,
      });
    });
    child.stdin.end(JSON.stringify(options.input, null, 2));
  });
}
