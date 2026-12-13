// One scan: read the signed files, ask the target which build it is, and produce a bundle.
// In P4 no check runs, so every scenario is reported as not checked (INV-6).

import { resolve } from "node:path";
import {
  type Bundle,
  type BundleContract,
  contractPaths,
  loadContract,
  loadScenarios,
  loadTokens,
  type NotChecked,
  runId,
  SCENARIOS_PATH,
  type ValidationError,
  validateWorkspace,
} from "@seam/core";
import manifest from "../package.json" with { type: "json" };

export const scannerVersion: string = manifest.version;

export const NO_CHECKS_REASON = "no checks implemented";

export interface ScanOptions {
  /** Repo root holding `.seam/`. */
  root: string;
  /** Base URL of the build to scan. */
  target: string;
  runner: string;
  /** When the run started. */
  time: Date;
  /** Commit of the checkout at `root`. */
  commit: string;
  /** Fetches and parses a JSON document. Injected so tests need no network. */
  fetchJson: (url: string) => Promise<unknown>;
}

export type ScanResult = { ok: true; bundle: Bundle } | { ok: false; errors: ValidationError[] };

function fail(code: string, message: string): ScanResult {
  return { ok: false, errors: [{ code, pointer: "", message }] };
}

/** The URL of a path on the target, whether or not the target ends in a slash. */
export function targetUrl(target: string, path: string): string {
  return `${target.replace(/\/+$/, "")}${path}`;
}

async function buildSha(options: ScanOptions): Promise<string | ScanResult> {
  const url = targetUrl(options.target, "/seam-build.json");
  let body: unknown;
  try {
    body = await options.fetchJson(url);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    return fail("scan/build-unreadable", `cannot read ${url}: ${reason}`);
  }
  const sha = typeof body === "object" && body !== null && "sha" in body ? body.sha : undefined;
  if (typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha)) {
    return fail("scan/build-invalid", `${url} must be { "sha": "<40 hex characters>" }`);
  }
  return sha;
}

/** Runs a scan and returns its bundle. It writes nothing. */
export async function scan(options: ScanOptions): Promise<ScanResult> {
  // A scan against signed files that do not validate would measure against nothing.
  const invalid = validateWorkspace(options.root).flatMap((report) =>
    report.errors.map((error) => ({ ...error, message: `${report.path}: ${error.message}` })),
  );
  if (invalid.length > 0) return { ok: false, errors: invalid };

  const scenarios = loadScenarios(resolve(options.root, SCENARIOS_PATH));
  if (!scenarios.ok) return scenarios;

  const contracts: BundleContract[] = [];
  const named = new Set<string>();
  for (const path of contractPaths(options.root)) {
    const loaded = loadContract(path);
    if (!loaded.ok) return loaded;
    const tokens = loadTokens(resolve(options.root, loaded.contract.source.tokens));
    if (!tokens.ok) return tokens;
    const { id, revision } = loaded.contract;
    contracts.push({ id, revision, commit: options.commit, tokens: tokens.tokens.revision });
    for (const scenario of loaded.contract.scenarios) named.add(scenario);
  }
  if (contracts.length === 0) return fail("scan/no-contracts", "no contracts in .seam/contracts");

  const build = await buildSha(options);
  if (typeof build !== "string") return build;

  const notChecked: NotChecked[] = scenarios.scenarios
    .filter((scenario) => named.has(scenario.id))
    .map((scenario) => ({ scenario: scenario.id, reason: NO_CHECKS_REASON }));

  return {
    ok: true,
    bundle: {
      run: runId(options.time, options.runner, build),
      runner: options.runner,
      scanner: scannerVersion,
      inputs: { target: options.target, build, contracts },
      coverage: { checked: [], notChecked },
      observations: [],
    },
  };
}
