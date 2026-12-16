import {
  bundle,
  contract,
  object,
  type Pair,
  parseResponse,
  proposal,
  question,
  type Recommendation,
  same,
  words,
} from "./responses.ts";
import { type Account, examples, prompts, type Terms } from "./together.tsx";

type Task = NonNullable<Recommendation["followUp"]>;
interface Original {
  format: "seam-deliberation-v1";
  mode: "Fictional example" | "Unsigned local exercise";
  authority: string;
  status: string;
  question: string;
  proposal: string;
  run: string;
  build: string;
  revision: number;
  originalResponses: Pair;
  supersededDrafts: { id: number; discussion: Terms; accounts: Account[] }[];
  discussion: Terms;
  accounts: Account[];
  followUp: Task[] | "Unassigned";
}
export const actions = ["Reaffirm", "Revise", "Reverse", "Defer"] as const;
export const updates = [
  "Implementation",
  "Outcome",
  "Flag for review",
  "Accept follow-up",
  "Report completion",
  "Reopen task",
  "Add task evidence",
  ...actions,
] as const;
export type Kind = (typeof updates)[number];
export const decision = (kind: Kind) => actions.some((a) => a === kind);
export const taskUpdate = (kind: Kind) =>
  ["Report completion", "Reopen task", "Add task evidence"].includes(kind);
export interface Entry {
  id: number;
  previous: number;
  decision: number;
  at: string;
  actor: string;
  kind: Kind;
  note: string;
  evidence: string;
  taskId?: string;
  accepted?: Task;
  terms?: Pick<Terms, "choice" | "tradeoff" | "revisit">;
}
export interface Journal {
  format: "seam-history-v1";
  original: Original;
  events: Entry[];
}
function valid(ok: unknown): asserts ok {
  if (!ok)
    throw new Error(
      "The file is incomplete or inconsistent. Open an unedited V4.6 discussion or V4.7 history export.",
    );
}
function date(s: unknown): s is string {
  return words(s) && Number.isFinite(Date.parse(s));
}
function task(t: unknown, author: string) {
  valid(
    object(t) &&
      t.owner === author &&
      words(t.task) &&
      words(t.recipient) &&
      date(t.due) &&
      new Date(t.due).toISOString().slice(0, 10) === t.due &&
      Object.keys(t).length === 4,
  );
}
function draft(d: unknown, pair: Pair, final: boolean) {
  valid(object(d) && object(d.discussion) && Array.isArray(d.accounts) && d.accounts.length <= 2);
  const terms = d.discussion;
  valid(
    Object.keys(prompts).every((k) => words(terms[k])) &&
      Object.keys(terms).length === Object.keys(prompts).length,
  );
  if (final) valid(d.accounts.length === 2);
  for (const [i, a] of d.accounts.entries()) {
    valid(
      object(a) &&
        words(a.author) &&
        a.author === pair[i]?.author &&
        date(a.recordedAt) &&
        (a.stance === "confirm" || a.stance === "dispute") &&
        (a.objection === null || typeof a.objection === "string") &&
        (a.stance !== "dispute" || words(a.objection)) &&
        Object.keys(a).length === 5,
    );
    if (a.followUp !== null) task(a.followUp, a.author);
  }
}
function original(raw: unknown): Original {
  valid(
    object(raw) &&
      raw.format === "seam-deliberation-v1" &&
      (raw.mode === "Fictional example" || raw.mode === "Unsigned local exercise") &&
      raw.authority === "Self-reported accounts only. No GitHub approval or rollout." &&
      raw.question === question &&
      raw.proposal === proposal &&
      Array.isArray(raw.originalResponses) &&
      raw.originalResponses.length === 2,
  );
  const [a, b] = raw.originalResponses.map((r) => parseResponse(JSON.stringify(r), true));
  valid(a && b && raw.build === a.build && raw.run === a.run && raw.revision === a.revision);
  const name = (s: string) => s.trim().normalize("NFKC").toLowerCase();
  valid(name(a.author) !== name(b.author));
  for (const key of [
    "build",
    "run",
    "revision",
    "rowCounts",
    "coverage",
    "automatedEvidenceCompleteAndPassing",
  ] as const)
    valid(same(a[key], b[key]));
  valid(Array.isArray(raw.supersededDrafts));
  for (const [i, item] of raw.supersededDrafts.entries()) {
    valid(object(item) && item.id === i + 1 && Object.keys(item).length === 3);
    draft(item, [a, b], false);
  }
  draft(raw, [a, b], true);
  const accounts = raw.accounts as Account[];
  const tasks = accounts.flatMap((a) => (a.followUp ? [a.followUp] : []));
  valid(
    raw.status ===
      (accounts.some((a) => a.stance === "dispute")
        ? "Disputed account"
        : "Both confirmed the account") && same(raw.followUp, tasks.length ? tasks : "Unassigned"),
  );
  valid(Object.keys(raw).length === 14);
  return raw as unknown as Original;
}

export function current(j: Journal) {
  return j.events.findLast((e) => decision(e.kind));
}
// Replay once, in file order. Only final accounts seed tasks. Earlier offers never transfer.
function replay(original: Original, events: Entry[]) {
  const tasks = new Map<string, Task & { id: string; reported: boolean; references: Entry[] }>();
  function add(id: string, t: Task, entry?: Entry) {
    tasks.set(id, {
      ...t,
      id,
      reported: false,
      references: entry && words(entry.evidence) ? [entry] : [],
    });
  }
  original.accounts.forEach((a, i) => {
    if (a.followUp) add(`original-${i}`, a.followUp);
  });
  let prior = 0;
  for (const [i, e] of events.entries()) {
    valid(
      object(e) &&
        e.id === i + 1 &&
        e.previous === e.id - 1 &&
        e.decision === prior &&
        date(e.at) &&
        original.accounts.some((a) => a.author === e.actor) &&
        updates.includes(e.kind) &&
        words(e.note) &&
        typeof e.evidence === "string",
    );
    const extra = decision(e.kind) || taskUpdate(e.kind) || e.kind === "Accept follow-up";
    valid(Object.keys(e).length === (extra ? 9 : 8));
    if (decision(e.kind)) {
      valid(
        object(e.terms) &&
          words(e.terms.choice) &&
          words(e.terms.tradeoff) &&
          words(e.terms.revisit) &&
          Object.keys(e.terms).length === 3,
      );
      prior = e.id;
    } else if (e.kind === "Accept follow-up") {
      task(e.accepted, e.actor);
      valid(e.accepted && e.accepted.task === e.note);
      add(`event-${e.id}`, e.accepted, e);
    } else if (taskUpdate(e.kind)) {
      valid(words(e.taskId));
      const t = tasks.get(e.taskId);
      valid(t && e.actor === t.owner);
      if (e.kind === "Add task evidence") valid(words(e.evidence));
      else {
        valid(t.reported === (e.kind === "Reopen task"));
        t.reported = e.kind === "Report completion";
      }
      if (words(e.evidence)) t.references.push(e);
    }
  }
  return [...tasks.values()];
}
export function commitments(j: Journal) {
  return replay(j.original, j.events);
}
export function append(j: Journal, e: Entry): Journal {
  const updated = { ...j, events: [...j.events, e] };
  commitments(updated);
  return updated;
}

export function importJournal(text: string): Journal {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Choose a JSON discussion or history file.");
  }
  valid(object(raw));
  const saved = raw.format === "seam-history-v1";
  const result: Journal = {
    format: "seam-history-v1",
    original: original(saved ? raw.original : raw),
    events: [],
  };
  if (saved) {
    valid(Object.keys(raw).length === 3 && Array.isArray(raw.events));
    result.events = raw.events;
    commitments(result);
  }
  return result;
}

export function exampleJournal(): Journal {
  const pair = examples();
  const today = new Date();
  function day(offset: number) {
    const d = new Date(today);
    d.setDate(d.getDate() + offset);
    return d.toISOString();
  }
  const accounts: Account[] = pair.map((r, i) => ({
    author: r.author,
    recordedAt: day(-12),
    stance: "confirm",
    objection: i ? "I still prefer Standard on both screens." : null,
    followUp: {
      owner: r.author,
      task: i ? "Observe near-identical transfers" : "Enable the desktop trial",
      recipient: i ? "Operations" : "Finance Controls",
      due: day(i ? -1 : -7).slice(0, 10),
    },
  }));
  for (const r of pair) r.preparedAt = day(-13);
  const j: Journal = {
    format: "seam-history-v1",
    original: {
      format: "seam-deliberation-v1",
      mode: "Fictional example",
      authority: "Self-reported accounts only. No GitHub approval or rollout.",
      status: "Both confirmed the account",
      question,
      proposal,
      run: bundle.run,
      build: bundle.inputs.build,
      revision: contract.revision,
      originalResponses: pair,
      supersededDrafts: [],
      discussion: {
        common: "Keep the complete reference visible.",
        difference: "Fewer scrolls may make similar payments harder to distinguish.",
        choice: "Trial Compact on desktop for two weeks",
        reason: "More transfers fit in the desktop comparison.",
        tradeoff: "Analysts may overlook a one-digit difference. Keep Standard on phones.",
        revisit: "Reopen if anyone selects the wrong transfer.",
      },
      accounts,
      followUp: accounts.flatMap((a) => (a.followUp ? [a.followUp] : [])),
    },
    events: [],
  };
  const entries: [Kind, string, string][] = [
    [
      "Implementation",
      "Desktop trial enabled for the practice team.",
      "Trial build A · release note",
    ],
    ["Report completion", "Enabled the trial and notified Finance Controls.", ""],
    [
      "Outcome",
      "One analyst selected the wrong Atlas transfer and corrected it before confirming.",
      "Observation note 3 · practice session",
    ],
    [
      "Flag for review",
      "The wrong selection meets our trigger. Should the trial continue?",
      "Observation note 3",
    ],
  ];
  return entries.reduce(
    (state, [kind, note, evidence], i) =>
      append(state, {
        id: i + 1,
        previous: i,
        decision: 0,
        at: day([-10, -9, -2, 0][i] ?? 0),
        actor: i < 2 ? "Sam" : "Rae",
        kind,
        note,
        evidence,
        ...(i === 1 ? { taskId: "original-0" } : {}),
      }),
    j,
  );
}
