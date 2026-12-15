// Only accept coded exports. Never echo an input value, filename or unknown field in diagnostics.
const schedules = [
  ["AX", "BY", "CZ"],
  ["BZ", "CX", "AY"],
  ["CY", "AZ", "BX"],
  ["CZ", "BY", "AX"],
  ["AY", "CX", "BZ"],
  ["BX", "AZ", "CY"],
];
const items = ["choice", "reason", "tradeoff", "commitment", "reconsideration"] as const;
const dimensions = ["intent", "evidence", "alternatives", "tradeoffs"] as const;
const missing = ["unanswered", "lost", "withdrawn", "unresolved"] as const;
const misses = ["unspecified", "conflict", "sharedError", "unknownAnswer"] as const;

class Invalid extends Error {}
function check(ok: unknown, at: string): asserts ok {
  if (!ok) throw new Invalid(`Invalid pilot export at ${at}`);
}

function fields<K extends string>(input: unknown, keys: readonly K[], at: string) {
  check(
    input &&
      typeof input === "object" &&
      !Array.isArray(input) &&
      Object.keys(input).length === keys.length &&
      keys.every((k) => Object.hasOwn(input, k)),
    at,
  );
  return input as Record<K, unknown>;
}

function code<const T>(value: unknown, options: readonly T[], at: string): T {
  check(
    options.some((o) => o === value),
    at,
  );
  return value as T;
}

function minutes(value: unknown, at: string) {
  check(
    value === null ||
      (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1440),
    at,
  );
  return value;
}

function task(input: unknown, assignment: string, position: number, at: string) {
  const t = fields(
    input,
    [
      "completion",
      "accepted",
      "recall",
      "facts",
      "reasoning",
      "voice",
      "pressure",
      "active",
      "elapsed",
      "delivery",
    ],
    at,
  );
  const completion = code(
    t.completion,
    ["decision", "deferral", "timeout", "abandoned"],
    `${at}.completion`,
  );
  const completed = completion === "decision" || completion === "deferral";
  const accepted = code(t.accepted, [true, false, null], `${at}.accepted`);
  const recall = completed ? fields(t.recall, items, `${at}.recall`) : null;
  if (!completed) check(t.recall === null, `${at}.recall`);
  const scores = items.map((k) => {
    if (!recall) return null;
    const result = code(recall[k], ["match", ...misses, ...missing], `${at}.recall.${k}`);
    if (k === "commitment" && result === "match") check(accepted === true, `${at}.accepted`);
    return result;
  });
  const total = scores.every((s) => s === "match" || misses.some((m) => m === s))
    ? scores.filter((s) => s === "match").length
    : null;
  const facts = t.facts;
  check(Array.isArray(facts) && facts.length === 2, `${at}.facts`);
  const codes = facts.map((f) => code(f, [0, 1, 2, ...missing], `${at}.facts`));
  const used = codes.every((f) => typeof f === "number")
    ? codes.filter((f) => f === 2).length
    : null;
  const reasoning = fields(t.reasoning, dimensions, `${at}.reasoning`);
  const judgments = dimensions.map((k) =>
    code(
      reasoning[k],
      ["supported", "missing", "contradicted", "unscorable"],
      `${at}.reasoning.${k}`,
    ),
  );
  const voice = code(t.voice, ["low", "clear", "partial", "none"], `${at}.voice`);
  const pressure = code(t.pressure, [true, false, null], `${at}.pressure`);
  const delivery = assignment.startsWith("C")
    ? code(t.delivery, ["received", "failed"], `${at}.delivery`)
    : code(t.delivery, [null], `${at}.delivery`);
  const elapsed = minutes(t.elapsed, `${at}.elapsed`);
  const active = t.active;
  check(Array.isArray(active) && active.length === 2, `${at}.active`);
  const a = minutes(active[0], `${at}.active`),
    b = minutes(active[1], `${at}.active`);
  if (elapsed !== null) check((a ?? 0) <= elapsed && (b ?? 0) <= elapsed, `${at}.active`);
  return {
    condition: assignment.charAt(0),
    caseId: assignment.charAt(1),
    position,
    completion,
    completed,
    accepted,
    scores,
    total,
    codes,
    used,
    judgments,
    voice,
    pressure,
    delivery,
    elapsed,
    personMinutes: a === null || b === null ? null : Number((a + b).toFixed(6)),
  };
}
type Task = ReturnType<typeof task>;

function parse(input: unknown) {
  const data = fields(input, ["version", "pairs"], "root");
  check(data.version === 1, "version");
  const pairs = data.pairs;
  check(Array.isArray(pairs) && pairs.length > 0 && pairs.length <= 10, "pairs");
  const seen = new Set<string>();
  let extra = 0;
  const parsed = pairs.map((p, i) => {
    const at = `pairs[${i}]`;
    const { block, row, tasks } = fields(p, ["block", "row", "tasks"], at);
    check(block === 1 || block === 2, `${at}.block`);
    if (block === 2) extra++;
    check(typeof row === "number" && Number.isInteger(row), `${at}.row`);
    const schedule = schedules[row - 1];
    check(schedule && !seen.has(`${block}-${row}`), `${at}.row`);
    seen.add(`${block}-${row}`);
    check(
      Array.isArray(tasks) && tasks.length === 3 && tasks.some((t) => t !== null),
      `${at}.tasks`,
    );
    return schedule.flatMap((assignment, j) =>
      tasks[j] === null ? [] : [task(tasks[j], assignment, j + 1, `${at}.tasks[${j}]`)],
    );
  });
  check(extra <= 4, "pairs");
  return parsed;
}

function counts<const K extends string | number>(values: unknown[], labels: readonly K[]) {
  return Object.fromEntries(labels.map((k) => [k, values.filter((v) => v === k).length])) as Record<
    K,
    number
  >;
}
function distribution(values: (number | null)[]) {
  const sorted = values.filter((v) => v !== null).sort((a, b) => a - b);
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  return {
    n,
    missing: values.length - n,
    median: n ? ((sorted[mid] ?? 0) + (sorted[n - 1 - mid] ?? 0)) / 2 : null,
    min: sorted[0] ?? null,
    max: sorted.at(-1) ?? null,
  };
}
function baseline(tasks: Task[]) {
  const completed = tasks.filter((t) => t.completed);
  const both = tasks.filter((t) => t.voice === "low" || t.voice === "clear");
  return {
    started: tasks.length,
    completion: counts(
      tasks.map((t) => t.completion),
      ["decision", "deferral", "timeout", "abandoned"],
    ),
    failedDeliveries: tasks.filter((t) => t.delivery === "failed").length,
    recall: distribution(completed.map((t) => t.total)),
    items: Object.fromEntries(
      items.map((k, i) => {
        const values = completed.map((t) => t.scores[i]);
        const scorable = values.filter((v) => v === "match" || misses.some((m) => m === v)).length;
        return [k, { scorable, ...counts(values, ["match", ...misses, ...missing]) }];
      }),
    ),
    acceptance: {
      explicit: completed.filter((t) => t.accepted).length,
      known: completed.filter((t) => t.accepted !== null).length,
    },
    factsUsed: distribution(tasks.map((t) => t.used)),
    factCodes: counts(
      tasks.flatMap((t) => t.codes),
      [0, 1, 2, ...missing],
    ),
    reasoning: Object.fromEntries(
      dimensions.map((k, i) => [
        k,
        counts(
          tasks.map((t) => t.judgments[i]),
          ["supported", "missing", "contradicted", "unscorable"],
        ),
      ]),
    ),
    voice: {
      both: both.length,
      ...counts(
        tasks.map((t) => t.voice),
        ["low", "clear", "partial", "none"],
      ),
      pressure: tasks.filter((t) => t.pressure).length,
      pressureUnknown: tasks.filter((t) => t.pressure === null).length,
    },
    elapsed: distribution(tasks.map((t) => t.elapsed)),
    completedPersonMinutes: distribution(completed.map((t) => t.personMinutes)),
  };
}

function differences(values: number[], pairs: number) {
  values.sort((a, b) => a - b);
  return {
    ...distribution(values),
    missing: pairs - values.length,
    differences: values,
    positive: values.filter((v) => v > 0).length,
    tied: values.filter((v) => v === 0).length,
    negative: values.filter((v) => v < 0).length,
  };
}
function contrast(pairs: Task[][], later: string, base: string) {
  const recall: number[] = [],
    facts: number[] = [],
    effort: number[] = [];
  const faster = {
    count: 0,
    lowerRecall: 0,
    weakerReasoning: 0,
    lostVoice: 0,
    pressure: 0,
    incompleteEvidence: 0,
  };
  for (const pair of pairs) {
    const a = pair.find((t) => t.condition === later),
      b = pair.find((t) => t.condition === base);
    if (!a || !b) continue;
    if (a.total !== null && b.total !== null) recall.push(a.total - b.total);
    if (a.used !== null && b.used !== null) facts.push(a.used - b.used);
    if (!a.completed || !b.completed || a.personMinutes === null || b.personMinutes === null)
      continue;
    const delta = Number((a.personMinutes - b.personMinutes).toFixed(6));
    effort.push(delta);
    if (delta >= 0) continue;
    faster.count++;
    if (a.total !== null && b.total !== null && a.total < b.total) faster.lowerRecall++;
    if (
      a.judgments.some(
        (j, i) =>
          (j === "missing" && b.judgments[i] === "supported") ||
          (j === "contradicted" &&
            (b.judgments[i] === "supported" || b.judgments[i] === "missing")),
      )
    )
      faster.weakerReasoning++;
    if (a.voice === "low" && b.voice === "clear") faster.lostVoice++;
    if (a.pressure) faster.pressure++;
    if (
      [a, b].some(
        (t) =>
          t.total === null ||
          t.judgments.includes("unscorable") ||
          t.voice === "partial" ||
          t.voice === "none" ||
          t.pressure === null,
      )
    )
      faster.incompleteEvidence++;
  }
  return {
    pairs: pairs.length,
    recall: differences(recall, pairs.length),
    factsUsed: differences(facts, pairs.length),
    personMinutes: differences(effort, pairs.length),
    faster,
  };
}

function comparisons(pairs: Task[][]) {
  return {
    CminusB: contrast(pairs, "C", "B"),
    BminusA: contrast(pairs, "B", "A"),
    CminusA: contrast(pairs, "C", "A"),
  };
}

export function researchReport(input: unknown) {
  try {
    const pairs = parse(input);
    const tasks = pairs.flat();
    return {
      version: 1,
      pairs: pairs.length,
      byCondition: Object.fromEntries(
        ["A", "B", "C"].map((c) => [c, baseline(tasks.filter((t) => t.condition === c))]),
      ),
      byCase: Object.fromEntries(
        ["X", "Y", "Z"].map((c) => [c, baseline(tasks.filter((t) => t.caseId === c))]),
      ),
      byPosition: Object.fromEntries(
        [1, 2, 3].map((p) => [p, baseline(tasks.filter((t) => t.position === p))]),
      ),
      assigned: comparisons(pairs),
      excludingFailedDeliveries: comparisons(
        pairs.map((pair) => pair.filter((t) => t.delivery !== "failed")),
      ),
    };
  } catch (error) {
    if (error instanceof Invalid) return { error: error.message };
    throw error;
  }
}
