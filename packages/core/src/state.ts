// The repo's current findings, put together from the index, the signed files and GitHub.
// The CLI and the server both call this, so they cannot disagree (INV-8).

import { resolve } from "node:path";
import { type Contract, loadContract } from "./contract.ts";
import { loadDismissed } from "./dismissed.ts";
import { deriveFindings, type Finding } from "./findings.ts";
import type { GitHubPort, PullRequest } from "./github.ts";
import { DB_FILE, type LatestScan, readIndex } from "./index-db.ts";
import type { ValidationError } from "./validation.ts";
import { contractPaths, DISMISSED_PATH } from "./workspace.ts";

/**
 * Whether GitHub was read. Without it no finding can read change-pending.
 *
 * A repo with no GitHub remote is "ok": it has no pull requests, and that is known, not
 * unread. "unavailable" is for a GitHub that exists and did not answer.
 */
export type GitHubStatus =
  { status: "ok" } | { status: "offline" } | { status: "unavailable"; reason: string };

export interface FindingsState {
  bundles: number;
  latestScan: LatestScan | undefined;
  github: GitHubStatus;
  findings: Finding[];
  contracts: Contract[];
}

export type FindingsResult =
  { ok: true; state: FindingsState } | { ok: false; where: string; errors: ValidationError[] };

/**
 * Reads findings and derives their state. `github` is the port to ask for open pull requests,
 * "offline" to skip it on purpose, or undefined when the repo has no GitHub remote.
 */
export async function readFindings(
  root: string,
  github: GitHubPort | "offline" | undefined,
): Promise<FindingsResult> {
  // GitHub is optional.
  let pullRequests: PullRequest[] = [];
  let status: GitHubStatus;
  if (github === "offline") {
    status = { status: "offline" };
  } else if (github === undefined) {
    status = { status: "ok" };
  } else {
    try {
      pullRequests = await github.openPullRequests();
      status = { status: "ok" };
    } catch (error) {
      status = {
        status: "unavailable",
        reason: error instanceof Error ? error.message : "unknown error",
      };
    }
  }

  return readLocalFindings(root, pullRequests, status);
}

/** Synchronous validation uses the current index and signed files without querying GitHub. */
export function readLocalFindings(
  root: string,
  pullRequests: readonly PullRequest[] = [],
  status: GitHubStatus = { status: "offline" },
): FindingsResult {
  const index = readIndex(resolve(root, DB_FILE));
  if (!index.ok) return { ok: false, where: "", errors: index.errors };

  // Signed files: exceptions live in contracts, measurement errors in the dismissed list.
  const contracts: Contract[] = [];
  for (const path of contractPaths(root)) {
    const loaded = loadContract(path);
    if (!loaded.ok) return { ok: false, where: path, errors: loaded.errors };
    contracts.push(loaded.contract);
  }
  const dismissed = loadDismissed(resolve(root, DISMISSED_PATH));
  if (!dismissed.ok) return { ok: false, where: DISMISSED_PATH, errors: dismissed.errors };

  return {
    ok: true,
    state: {
      bundles: index.index.bundles,
      latestScan: index.index.latestScan,
      github: status,
      findings: deriveFindings(index.index.records, {
        pullRequests,
        contracts,
        dismissed: dismissed.dismissed,
      }),
      contracts,
    },
  };
}
