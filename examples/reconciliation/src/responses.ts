import type { Bundle, Contract, Scenario } from "@seam/core";

declare const EVIDENCE: {
  hosted: boolean;
  bundle: Bundle;
  contract: Contract;
  scenarios: Scenario[];
  counts: Record<string, number>;
  complete: boolean;
};
export const { bundle, contract, counts, scenarios, complete, hosted } = EVIDENCE;
export const build = bundle.inputs.build;
const source = `https://github.com/justiny/seam/blob/${build}/`;
export const request = `${source}docs/pilot/transaction-density.md`;
export const agreement = `${source}.seam/pilots/reconciliation/README.md`;
export const automated = bundle.observations.filter((o) => o.check !== "manual");
export const manual = contract.requirements.filter((r) => r.kind === "manual");
export const question = "Should we show more payments at once?";
export const proposal =
  "Make the rows shorter on desktop and phone. Keep the same payment details and confirmation step.";
export const choices = [
  "Keep Standard",
  "Compact on desktop only",
  "Compact everywhere",
  "Defer the change",
];

export function responseRecord(read: (key: string) => string, follow: boolean) {
  return {
    status: "Practice response · self-reported, unsigned",
    preparedAt: new Date().toISOString(),
    question,
    request,
    proposal,
    agreement,
    revision: contract.revision,
    build,
    run: bundle.run,
    automatedEvidenceCompleteAndPassing: complete,
    coverage: bundle.coverage,
    rowCounts: counts,
    manualChecksPending: manual.map((r) => r.id),
    author: read("author"),
    choice: read("choice"),
    reason: read("reason"),
    priority: read("priority"),
    evidence: read("evidence"),
    uncertainty: read("uncertainty"),
    reservation: read("reservation") || null,
    revisit: read("revisit"),
    followUp: follow
      ? {
          owner: read("author"),
          task: read("task"),
          recipient: read("recipient"),
          due: read("due"),
        }
      : null,
  };
}

export type Recommendation = ReturnType<typeof responseRecord>;
export type Pair = [Recommendation, Recommendation];

export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function same(value: unknown, expected: unknown): boolean {
  if (Array.isArray(expected))
    return (
      Array.isArray(value) &&
      expected.length === value.length &&
      expected.every((item, i) => same(value[i], item))
    );
  if (object(expected))
    return (
      object(value) &&
      Object.keys(expected).length === Object.keys(value).length &&
      Object.entries(expected).every(
        ([key, item]) => Object.hasOwn(value, key) && same(value[key], item),
      )
    );
  return value === expected;
}
export function words(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

// Reconstruct the supported response shape. Never carry unknown file fields into a download.
export function parseResponse(text: string, historical = false): Recommendation {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Choose a valid JSON response.");
  }
  const invalid = new Error("Choose an original individual response exported by this review.");
  if (
    !object(raw) ||
    !words(raw.author) ||
    !words(raw.reason) ||
    !words(raw.revisit) ||
    !words(raw.choice) ||
    !choices.includes(raw.choice) ||
    !words(raw.preparedAt) ||
    !Number.isFinite(Date.parse(raw.preparedAt))
  )
    throw invalid;
  const follow = raw.followUp;
  if (
    follow !== null &&
    (!object(follow) ||
      follow.owner !== raw.author ||
      !words(follow.task) ||
      !words(follow.recipient) ||
      !words(follow.due) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(follow.due) ||
      !Number.isFinite(Date.parse(follow.due)) ||
      new Date(follow.due).toISOString().slice(0, 10) !== follow.due)
  )
    throw invalid;
  const fields = { ...raw, ...follow };
  const normalized = responseRecord(
    (key) => (typeof fields[key] === "string" ? fields[key] : ""),
    follow !== null,
  );
  normalized.preparedAt = raw.preparedAt;
  if (historical) {
    // A V4.6 export belongs to its own scan. Never substitute the open folder's measurements.
    const coverage = raw.coverage;
    const rows = raw.rowCounts;
    if (
      !words(raw.build) ||
      !/^[a-f0-9]{40}$/.test(raw.build) ||
      !words(raw.run) ||
      !/^\d{8}T\d{9}Z-local-pilot-[a-f0-9]{7}$/.test(raw.run) ||
      !raw.run.endsWith(raw.build.slice(0, 7)) ||
      !object(coverage) ||
      !Array.isArray(coverage.checked) ||
      !Array.isArray(coverage.notChecked) ||
      !coverage.checked.every(words) ||
      !coverage.notChecked.every(
        (g) => object(g) && words(g.scenario) && words(g.reason) && Object.keys(g).length === 2,
      ) ||
      !object(rows) ||
      typeof raw.automatedEvidenceCompleteAndPassing !== "boolean"
    )
      throw invalid;
    const checked = coverage.checked;
    const ids = [...coverage.checked, ...coverage.notChecked.map((g) => g.scenario)];
    if (
      !same(ids.sort(), [...contract.scenarios].sort()) ||
      Object.keys(coverage).length !== 2 ||
      Object.entries(rows).some(
        ([id, n]) =>
          !ids.includes(id) || typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 12,
      ) ||
      Object.keys(rows).some((id) => !checked.includes(id)) ||
      (raw.automatedEvidenceCompleteAndPassing && Object.keys(rows).length !== ids.length)
    )
      throw invalid;
    normalized.run = raw.run;
    normalized.build = raw.build;
    normalized.request = request.replace(build, raw.build);
    normalized.agreement = agreement.replace(build, raw.build);
    normalized.automatedEvidenceCompleteAndPassing = raw.automatedEvidenceCompleteAndPassing;
    normalized.coverage = { checked: coverage.checked, notChecked: coverage.notChecked };
    normalized.rowCounts = Object.fromEntries(
      Object.entries(rows).map(([key, value]) => [key, Number(value)]),
    );
  }
  for (const key of [
    "run",
    "build",
    "revision",
    "coverage",
    "rowCounts",
    "manualChecksPending",
    "automatedEvidenceCompleteAndPassing",
  ] as const) {
    if (!same(raw[key], normalized[key]))
      throw new Error("Evidence differs. Use two responses from the same scan as this review.");
  }
  if (!same({ priority: "", evidence: "", uncertainty: "", ...raw }, normalized)) throw invalid;
  return normalized;
}

export async function readPair(files: File[]): Promise<Pair> {
  if (files.length !== 2) throw new Error("Select exactly two response files together.");
  const [a, b] = await Promise.all(
    files.map(async (file) => {
      if (file.size > 1024 * 1024) throw new Error("Each response must be 1 MiB or smaller.");
      return parseResponse(await file.text());
    }),
  );
  const name = (value: string) => value.trim().normalize("NFKC").toLowerCase();
  if (!a || !b || name(a.author) === name(b.author))
    throw new Error("Use distinct names or aliases for the two participants.");
  return [a, b];
}
