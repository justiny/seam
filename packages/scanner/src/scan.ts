// One scan: read the signed files, ask the target which build it is, and produce a bundle.
// A scenario that did not run is reported as not checked and never counts as a pass (INV-6).

import { resolve } from "node:path";
import {
  type Bundle,
  type BundleContract,
  contractPaths,
  loadContract,
  loadScenarios,
  loadTokens,
  type Observation,
  runId,
  SCENARIOS_PATH,
  type ValidationError,
  validateWorkspace,
} from "@seam/core";
import manifest from "../package.json" with { type: "json" };
import { checkBindings } from "./binding.ts";
import { checkManual } from "./manual.ts";
import type { Artifact, ContractInput, Render } from "./rendered.ts";

export const scannerVersion: string = manifest.version;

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
  /** Runs the rendered checks. Injected so tests can run without a browser. */
  render: Render;
  /**
   * The commit the target was built from, for a target that cannot say so itself, such as a
   * Storybook built from another repo. Left out, the target is asked at /seam-build.json.
   */
  build?: string;
  /**
   * Contract revisions on the default branch, when the scan is of a deployed build. A newer
   * or unknown contract there marks the bundle `rollout: pending`.
   */
  latest?: readonly { id: string; revision: number }[];
}

export type ScanResult =
  { ok: true; bundle: Bundle; artifacts: Artifact[] } | { ok: false; errors: ValidationError[] };

function fail(code: string, message: string): ScanResult {
  return { ok: false, errors: [{ code, pointer: "", message }] };
}

/** The URL of a path on the target, whether or not the target ends in a slash. */
export function targetUrl(target: string, path: string): string {
  return `${target.replace(/\/+$/, "")}${path}`;
}

/** True when the default branch holds a contract the scanned build does not have yet. */
function rolloutPending(
  latest: ScanOptions["latest"],
  scanned: readonly { id: string; revision: number }[],
): boolean {
  return (latest ?? []).some((newer) => {
    const deployed = scanned.find((contract) => contract.id === newer.id);
    return deployed === undefined || deployed.revision < newer.revision;
  });
}

async function buildSha(options: ScanOptions): Promise<string | ScanResult> {
  if (options.build !== undefined) {
    return /^[0-9a-f]{40}$/.test(options.build)
      ? options.build
      : fail("scan/build-invalid", "--build must be a full commit SHA: 40 hex characters");
  }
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

/** Runs a scan and returns its bundle and any evidence files. It writes nothing. */
export async function scan(options: ScanOptions): Promise<ScanResult> {
  // A scan against signed files that do not validate would measure against nothing.
  const invalid = validateWorkspace(options.root).flatMap((report) =>
    report.errors.map((error) => ({ ...error, message: `${report.path}: ${error.message}` })),
  );
  if (invalid.length > 0) return { ok: false, errors: invalid };

  const scenarios = loadScenarios(resolve(options.root, SCENARIOS_PATH));
  if (!scenarios.ok) return scenarios;

  const contracts: BundleContract[] = [];
  const inputs: ContractInput[] = [];
  const named = new Set<string>();
  for (const path of contractPaths(options.root)) {
    const loaded = loadContract(path);
    if (!loaded.ok) return loaded;
    const tokens = loadTokens(resolve(options.root, loaded.contract.source.tokens));
    if (!tokens.ok) return tokens;
    const { id, revision } = loaded.contract;
    contracts.push({ id, revision, commit: options.commit, tokens: tokens.tokens.revision });
    inputs.push({ contract: loaded.contract, tokens: tokens.tokens });
    for (const scenario of loaded.contract.scenarios) named.add(scenario);
  }
  if (contracts.length === 0) return fail("scan/no-contracts", "no contracts in .seam/contracts");

  const build = await buildSha(options);
  if (typeof build !== "string") return build;

  // Only scenarios a contract names are covered. The list order is the report order.
  const covered = scenarios.scenarios.filter((scenario) => named.has(scenario.id));
  let rendered: Awaited<ReturnType<Render>>;
  try {
    rendered = await options.render({
      target: options.target,
      scenarios: covered,
      contracts: inputs,
    });
  } catch (error) {
    const reason = error instanceof Error ? (error.message.split("\n")[0] ?? "") : "unknown error";
    return fail("scan/render-failed", `the rendered checks could not run: ${reason}`);
  }

  // Bindings are read from source and attestations from signed files, so each result holds in
  // every scenario. It is reported once per checked scenario the contract names, and never
  // for a scenario that did not run (INV-6).
  let fromFiles: Omit<Observation, "scenario">[];
  try {
    fromFiles = [
      ...checkBindings(options.root, inputs).map((r) => ({ ...r, check: "token-binding" })),
      ...checkManual(options.root, inputs).map((r) => ({ ...r, check: "manual" })),
    ];
  } catch (error) {
    const reason = error instanceof Error ? (error.message.split("\n")[0] ?? "") : "unknown error";
    return fail("scan/binding-failed", `the binding check could not run: ${reason}`);
  }
  const observations: Observation[] = [...rendered.observations];
  for (const scenario of rendered.checked) {
    for (const { contract } of inputs) {
      if (!contract.scenarios.includes(scenario)) continue;
      for (const result of fromFiles) {
        if (result.contract === contract.id) observations.push({ ...result, scenario });
      }
    }
  }

  // Report order: scenario, then contract, then the requirement's place in its contract.
  const scenarioOrder = covered.map((scenario) => scenario.id);
  const requirementOrder = inputs.flatMap(({ contract }) =>
    contract.requirements.map((requirement) => `${contract.id}/${requirement.id}`),
  );
  const rank = (o: Observation) =>
    scenarioOrder.indexOf(o.scenario) * requirementOrder.length +
    requirementOrder.indexOf(`${o.contract}/${o.requirement}`);
  observations.sort((a, b) => rank(a) - rank(b));

  return {
    ok: true,
    bundle: {
      run: runId(options.time, options.runner, build),
      runner: options.runner,
      scanner: scannerVersion,
      inputs: { target: options.target, build, contracts },
      ...(rolloutPending(options.latest, contracts) ? { rollout: "pending" as const } : {}),
      coverage: { checked: rendered.checked, notChecked: rendered.notChecked },
      observations,
    },
    artifacts: rendered.artifacts,
  };
}
