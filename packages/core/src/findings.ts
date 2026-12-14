// Findings: requirements that an observation fails. Nothing here is a second source of truth.
// A finding's history comes from bundles, and its state is derived each time it is read from
// bundles, open pull requests and signed files (INV-7).

import type { Bundle, Observation } from "./bundle.ts";
import type { Contract } from "./contract.ts";
import type { Dismissal } from "./dismissed.ts";
import { findingTrailers, type PullRequest } from "./github.ts";

/** `<contract>/<requirement>/<scenario>/<check>`. */
export function findingKey(
  observation: Pick<Observation, "contract" | "requirement" | "scenario" | "check">,
): string {
  const { contract, requirement, scenario, check } = observation;
  return `${contract}/${requirement}/${scenario}/${check}`;
}

/** What the bundles alone say about one key that has failed at least once. */
export interface FindingRecord {
  key: string;
  contract: string;
  requirement: string;
  scenario: string;
  check: string;
  /** The run in which this key first failed. */
  firstFailedRun: string;
  /** The most recent failing observation. */
  failed: {
    run: string;
    build: string;
    contractRevision: number;
    expected: string;
    observed: string;
    evidence?: string;
  };
  /** The most recent observation of this key that passed or failed. */
  latest: { run: string; build: string; outcome: "pass" | "fail" };
}

export type FindingState = "open" | "change-pending" | "verified" | "excepted" | "dismissed";

export interface Finding extends FindingRecord {
  state: FindingState;
  /** The open pull request that names this finding, when the state is change-pending. */
  pullRequest?: { number: number; url: string };
  /** The signed reason, when the state is excepted or dismissed. */
  reason?: string;
}

/**
 * Reduces bundles to one record per key that has ever failed. Bundles are read oldest first;
 * a run id starts with its UTC time, so sorting ids sorts by time.
 */
export function summariseFindings(bundles: readonly Bundle[]): FindingRecord[] {
  const records = new Map<string, FindingRecord>();
  const ordered = [...bundles].sort((a, b) => (a.run < b.run ? -1 : a.run > b.run ? 1 : 0));

  for (const bundle of ordered) {
    const revisions = new Map(bundle.inputs.contracts.map((c) => [c.id, c.revision]));
    for (const observation of bundle.observations) {
      // "needs-person" is neither a failure nor a pass. It leaves a finding as it was.
      if (observation.outcome === "needs-person") continue;
      const key = findingKey(observation);
      const existing = records.get(key);
      const latest = { run: bundle.run, build: bundle.inputs.build, outcome: observation.outcome };

      if (observation.outcome === "pass") {
        if (existing !== undefined) existing.latest = latest;
        continue;
      }

      const failed: FindingRecord["failed"] = {
        run: bundle.run,
        build: bundle.inputs.build,
        contractRevision: revisions.get(observation.contract) ?? 0,
        expected: observation.expected,
        observed: observation.observed,
        ...(observation.evidence === undefined ? {} : { evidence: observation.evidence }),
      };
      if (existing === undefined) {
        const { contract, requirement, scenario, check } = observation;
        records.set(key, {
          key,
          contract,
          requirement,
          scenario,
          check,
          firstFailedRun: bundle.run,
          failed,
          latest,
        });
      } else {
        existing.failed = failed;
        existing.latest = latest;
      }
    }
  }

  return [...records.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export interface FindingContext {
  /** Open pull requests. Leave empty when GitHub could not be read. */
  pullRequests: readonly PullRequest[];
  /** The signed contracts, for their exceptions. */
  contracts: readonly Contract[];
  /** The signed list of measurement errors. */
  dismissed: readonly Dismissal[];
}

/**
 * Derives each finding's state.
 *
 * A later passing observation always wins: the finding is verified. While the latest
 * observation still fails, a signed dismissal comes first, then a signed exception, then an
 * open pull request that names the key. Otherwise the finding is open.
 */
export function deriveFindings(
  records: readonly FindingRecord[],
  context: FindingContext,
): Finding[] {
  const pending = new Map<string, PullRequest>();
  for (const pull of [...context.pullRequests].sort((a, b) => a.number - b.number)) {
    for (const key of findingTrailers(pull.body)) {
      if (!pending.has(key)) pending.set(key, pull);
    }
  }
  const dismissed = new Map(context.dismissed.map((entry) => [entry.key, entry.reason]));

  return records.map((record): Finding => {
    if (record.latest.outcome === "pass") return { ...record, state: "verified" };

    const dismissal = dismissed.get(record.key);
    if (dismissal !== undefined) return { ...record, state: "dismissed", reason: dismissal };

    const exception = context.contracts
      .find((contract) => contract.id === record.contract)
      ?.exceptions?.find(
        (entry) =>
          entry.requirement === record.requirement &&
          (entry.scenario === undefined || entry.scenario === record.scenario),
      );
    if (exception !== undefined) return { ...record, state: "excepted", reason: exception.reason };

    const pull = pending.get(record.key);
    if (pull !== undefined) {
      return {
        ...record,
        state: "change-pending",
        pullRequest: { number: pull.number, url: pull.url },
      };
    }
    return { ...record, state: "open" };
  });
}
