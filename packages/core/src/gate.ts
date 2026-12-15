// The gate: does a scan block a change? It blocks on a failing observation that no signed
// exception covers, and on any scenario that was not checked. Needing a person does not block.
//
// One failure is not the code's doing: a pull request that changes only signed files, and
// fails a requirement it changed itself. There the contract has moved ahead of the code. That
// does not block. Once merged, the deployed scan opens a finding for it. See ADR 0028.

import type { Bundle, NotChecked, Observation } from "./bundle.ts";
import type { Contract, ContractException } from "./contract.ts";

/** The signed exception that covers an observation, if the contracts hold one. */
export function coveringException(
  contracts: readonly Contract[],
  observation: Pick<Observation, "contract" | "requirement" | "scenario">,
): ContractException | undefined {
  return contracts
    .find((contract) => contract.id === observation.contract)
    ?.exceptions?.find(
      (entry) =>
        entry.requirement === observation.requirement &&
        (entry.scenario === undefined || entry.scenario === observation.scenario),
    );
}

/**
 * The requirements a contract change added or altered, by id. With no base contract, the
 * contract is new and every requirement in it counts.
 */
export function changedRequirements(base: Contract | undefined, head: Contract): Set<string> {
  const before = new Map((base?.requirements ?? []).map((r) => [r.id, JSON.stringify(r)]));
  return new Set(
    head.requirements.filter((r) => before.get(r.id) !== JSON.stringify(r)).map((r) => r.id),
  );
}

/** Requirement ids by contract id: what a contract-only pull request changed. */
export type AheadOfCode = ReadonlyMap<string, ReadonlySet<string>>;

export interface GateResult {
  /** True when nothing blocks. */
  clear: boolean;
  /** Failing observations no exception covers. */
  failed: Observation[];
  /**
   * Failing observations on requirements that a contract-only pull request changed. The
   * contract is ahead of the code. They do not block, and each becomes a finding once merged.
   */
  ahead: Observation[];
  /** Failing observations a signed exception covers, with its reason. */
  excepted: { observation: Observation; reason: string }[];
  /** Scenarios that did not run. A scan with any of these is never clear (INV-6). */
  notChecked: NotChecked[];
  /** Manual requirements with no current attestation. Shown, but they do not block. */
  needsPerson: Observation[];
  passed: Observation[];
}

/** Sorts a bundle's observations into what blocks and what does not. */
export function gateBundle(
  bundle: Bundle,
  contracts: readonly Contract[],
  aheadOfCode: AheadOfCode = new Map(),
): GateResult {
  const result: GateResult = {
    clear: false,
    failed: [],
    ahead: [],
    excepted: [],
    notChecked: bundle.coverage.notChecked,
    needsPerson: [],
    passed: [],
  };
  for (const observation of bundle.observations) {
    if (observation.outcome === "pass") {
      result.passed.push(observation);
    } else if (observation.outcome === "needs-person") {
      result.needsPerson.push(observation);
    } else {
      const exception = coveringException(contracts, observation);
      if (exception !== undefined) {
        result.excepted.push({ observation, reason: exception.reason });
      } else if (aheadOfCode.get(observation.contract)?.has(observation.requirement) === true) {
        result.ahead.push(observation);
      } else {
        result.failed.push(observation);
      }
    }
  }
  // A scan that checked nothing proves nothing, so it cannot be clear either.
  result.clear =
    result.failed.length === 0 &&
    result.notChecked.length === 0 &&
    bundle.coverage.checked.length > 0;
  return result;
}

const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");

/** The gate result as GitHub-flavoured Markdown, for a workflow's job summary. */
export function gateMarkdown(bundle: Bundle, gate: GateResult): string {
  const contracts = bundle.inputs.contracts.map((c) => `${c.id} revision ${c.revision}`).join(", ");
  const evidence = (o: Observation) =>
    o.evidence === undefined
      ? ""
      : o.evidence.endsWith(".png")
        ? `\`${bundle.run}/${o.evidence}\` in the bundle artifact`
        : `\`${o.evidence}\``;
  const table = (rows: Observation[], extra?: (o: Observation) => string) => [
    `| Scenario | Requirement | Expected | Observed | ${extra === undefined ? "Evidence" : "Reason"} |`,
    "| --- | --- | --- | --- | --- |",
    ...rows.map(
      (o) =>
        `| ${o.scenario} | ${o.requirement} | ${cell(o.expected)} | ${cell(o.observed)} | ${cell((extra ?? evidence)(o))} |`,
    ),
  ];
  const lines = [
    `## Seam scan: ${gate.clear ? "clear" : "blocked"}`,
    "",
    `Build \`${bundle.inputs.build.slice(0, 7)}\`, ${contracts}. Run \`${bundle.run}\`.`,
    "",
    `**${gate.failed.length} failed, ${gate.passed.length} passed, ${gate.notChecked.length} scenarios not checked.** ${gate.excepted.length} excepted, ${gate.needsPerson.length} need a person.`,
  ];
  if (gate.ahead.length > 0) {
    lines.push(
      "",
      "### Ahead of the code",
      "",
      "This pull request changes these requirements and no code, so the code does not meet them yet. They do not block here. Once merged, each opens a finding at the next deployed scan.",
      "",
      ...table(gate.ahead),
    );
  }
  if (gate.failed.length > 0) {
    lines.push("", "### Failed", "", ...table(gate.failed));
  }
  if (gate.notChecked.length > 0) {
    lines.push("", "### Not checked", "", "| Scenario | Reason |", "| --- | --- |");
    lines.push(...gate.notChecked.map((n) => `| ${n.scenario} | ${cell(n.reason)} |`));
  }
  if (gate.excepted.length > 0) {
    const reasons = new Map(gate.excepted.map((e) => [e.observation, e.reason]));
    lines.push("", "### Excepted", "", "A signed exception covers these. They do not block.", "");
    lines.push(...table([...reasons.keys()], (o) => reasons.get(o) ?? ""));
  }
  if (gate.needsPerson.length > 0) {
    lines.push("", "### Needs a person", "", "These do not block.", "", ...table(gate.needsPerson));
  }
  if (gate.passed.length > 0) {
    lines.push(
      "",
      "<details><summary>Passed</summary>",
      "",
      ...table(gate.passed),
      "",
      "</details>",
    );
  }
  return `${lines.join("\n")}\n`;
}
