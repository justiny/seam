import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import example from "../../../docs/research/synthetic.json" with { type: "json" };
import { run } from "./index.ts";
import { researchReport } from "./research.ts";

const [a, b, c] = example.pairs[0]?.tasks ?? [];
assert.ok(a && b && c);
function row(tasks: unknown[], row = 1) {
  return { block: 1, row, tasks };
}
function report(...pairs: unknown[]) {
  const result = researchReport({ version: 1, pairs });
  if ("error" in result) assert.fail(result.error);
  return result;
}
test("synthetic pilot runs offline and flags mixed evidence for a faster decision", async () => {
  const cwd = fileURLToPath(new URL("../../../docs/research/", import.meta.url));
  const result = await run(["research", "report", "synthetic.json"], cwd);
  assert.equal(result.exitCode, 0);
  const r = report(...example.pairs);
  assert.deepEqual(JSON.parse(result.stdout), r);
  assert.equal(r.byCondition.A?.recall.median, 4);
  assert.equal(r.byCondition.B?.completion.deferral, 1);
  const d = r.assigned.CminusB;
  assert.equal(d.recall.median, -2);
  assert.equal(d.factsUsed.median, 1);
  assert.equal(d.personMinutes.median, -6);
  assert.deepEqual(d.faster, {
    count: 1,
    lowerRecall: 1,
    weakerReasoning: 1,
    lostVoice: 1,
    pressure: 1,
    incompleteEvidence: 0,
  });
});
test("pair differences follow assignment, preserve ties and exclude only failed deliveries in sensitivity analysis", () => {
  const r = report(
    row([a, b, c]),
    row([a, { ...c, recall: b?.recall, delivery: "failed" }, null], 2),
    row([null, b, null], 4),
  );
  const d = r.assigned.CminusB.recall;
  assert.deepEqual(d, {
    n: 2,
    missing: 1,
    median: -0.5,
    min: -2,
    max: 1,
    differences: [-2, 1],
    positive: 1,
    tied: 0,
    negative: 1,
  });
  assert.equal(r.assigned.CminusB.personMinutes.n, 2);
  assert.equal(r.excludingFailedDeliveries.CminusB.recall.n, 1);
  assert.equal(r.assigned.BminusA.recall.median, 1);
  assert.equal(r.assigned.CminusA.recall.median, -1);
  assert.equal(r.byCase.Z?.started, 2);
  assert.equal(r.byPosition[3]?.started, 1);
  assert.equal(r.byCondition.C?.failedDeliveries, 1);
  assert.equal(report(row([b, b, c])).assigned.BminusA.recall.tied, 1);
});
test("missing items leave other denominators intact and explicit unknown answers miss", () => {
  const r = report(
    row([
      a,
      b,
      {
        ...c,
        voice: "partial",
        recall: { ...c?.recall, choice: "unanswered", reason: "unknownAnswer" },
        facts: [2, "lost"],
      },
    ]),
  );
  const group = r.byCondition.C;
  assert.equal(group?.items.choice?.scorable, 0);
  assert.equal(group?.items.choice?.unanswered, 1);
  assert.equal(group?.items.reason?.scorable, 1);
  assert.equal(group?.items.reason?.match, 0);
  assert.equal(group?.voice.both, 0);
  assert.equal(group?.voice.pressure, 1);
  assert.equal(r.assigned.CminusB.recall.median, null);
  assert.equal(r.assigned.CminusB.factsUsed.n, 0);
  assert.equal(r.assigned.CminusB.faster.incompleteEvidence, 1);
});
test("timeouts and abandonment stay in completion but never yield savings or recall", () => {
  for (const completion of ["timeout", "abandoned"] as const) {
    const r = report(row([a, b, { ...c, completion, accepted: null, recall: null }]));
    assert.equal(r.byCondition.C?.completion[completion], 1);
    assert.equal(r.byCondition.C?.started, 1);
    assert.equal(r.assigned.CminusB.recall.n, 0);
    assert.equal(r.assigned.CminusB.personMinutes.n, 0);
    assert.equal(r.assigned.CminusB.faster.count, 0);
  }
  assert.equal(
    report(row([a, b, { ...c, active: [null, 2] }])).assigned.CminusB.personMinutes.n,
    0,
  );
});
test("reject inconsistent, identifying and duplicate records without echoing input", async () => {
  for (const pairs of [
    [row([a, b, c]), row([a, b, c])],
    [row([a, b, c], 7)],
    ...[
      { accepted: false },
      { active: [20, 1] },
      { facts: [1, 3] },
      { delivery: null },
      { secret: "secret" },
      { voice: "secret" },
    ].map((change) => [row([a, b, { ...c, ...change }])]),
  ]) {
    const result = researchReport({ version: 1, pairs });
    assert.ok("error" in result);
    assert.doesNotMatch(result.error, /secret/);
  }
  assert.equal((await run(["research", "report"])).exitCode, 2);
  const failed = await run(["research", "report", "secret.json"]);
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.stdout, "");
  assert.doesNotMatch(failed.stderr, /secret/);
});
