import { type FormEvent, useRef, useState } from "react";
import { PilotNav } from "./pilot-nav.tsx";
import {
  bundle,
  complete,
  contract,
  counts,
  hosted,
  manual,
  type Pair,
  proposal,
  question,
  type Recommendation,
  readPair,
  responseRecord,
} from "./responses.ts";
import "./together.css";

function rowComparison(size: "desktop" | "phone") {
  const current = counts[`standard-${size}`];
  const proposed = counts[`compact-${size}`];
  return current === undefined || proposed === undefined
    ? "Comparison unavailable"
    : `${current} → ${proposed} full rows`;
}

export function examples(): Pair {
  const sample = (fields: Record<string, string>) =>
    responseRecord((key) => fields[key] ?? "", false);
  return [
    sample({
      author: "Sam",
      choice: "Compact everywhere",
      priority: "Reduce scrolling",
      reason: "I want analysts to see more transfers without losing their place.",
      evidence: `Desktop · ${rowComparison("desktop")}. Phone · ${rowComparison("phone")}.`,
      uncertainty: "Does seeing more rows save time?",
      revisit: "A reviewer picks the wrong transfer.",
    }),
    sample({
      author: "Rae",
      choice: "Keep Standard",
      priority: "Prevent incorrect matches",
      reason: "The cost of matching the wrong payment falls on Finance and the payer.",
      evidence: "Two Atlas Supply North transfers differ by one digit in the reference.",
      uncertainty: "Can a reviewer spot that difference under time pressure?",
      reservation: "A target size check cannot tell me that.",
      revisit: "Analysts can distinguish the transfers in a timed trial.",
    }),
  ];
}

export function Position({ response: r }: { response: Recommendation }) {
  return (
    <article className="panel position">
      <span className="label">{r.author}</span>
      <h2>{r.choice}</h2>
      <dl>
        <dt>Priority</dt>
        <dd>{r.priority || "Not recorded"}</dd>
        <dt>Reason and tradeoff</dt>
        <dd>{r.reason}</dd>
        <dt>Evidence cited</dt>
        <dd>{r.evidence || "Not recorded"}</dd>
        <dt>Still uncertain</dt>
        <dd>{r.uncertainty || "Not recorded"}</dd>
        <dt>Reservation</dt>
        <dd>{r.reservation || "None recorded"}</dd>
        <dt>Reconsider when</dt>
        <dd>{r.revisit}</dd>
        <dt>Original offer</dt>
        <dd>
          {r.followUp
            ? `${r.followUp.task} · Report to ${r.followUp.recipient} by ${r.followUp.due}`
            : "None recorded"}
        </dd>
      </dl>
    </article>
  );
}

export const prompts = {
  common: "What do you agree on?",
  difference: "Where do your priorities differ? What remains uncertain?",
  choice: "What will you do, where and for how long? You can defer.",
  reason: "Which evidence or concern shaped this choice?",
  tradeoff: "Who bears the downside, and what remains unresolved?",
  revisit: "When or under what conditions will you reconsider?",
};
export type Terms = Record<keyof typeof prompts, string>;
export type Account = {
  author: string;
  recordedAt: string;
  stance: "confirm" | "dispute";
  objection: string | null;
  followUp: Recommendation["followUp"];
};

export function fields(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  for (const input of event.currentTarget.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "input[required],textarea[required]",
  )) {
    if (!input.value.trim()) {
      input.setCustomValidity("Use your own words.");
      input.reportValidity();
      input.setCustomValidity("");
      return;
    }
  }
  return (key: string) => String(data.get(key) ?? "");
}

function Personal({ author, onRecord }: { author: string; onRecord: (account: Account) => void }) {
  const [accept, setAccept] = useState(false);
  const [dispute, setDispute] = useState(false);
  function save(event: FormEvent<HTMLFormElement>) {
    const read = fields(event);
    if (!read) return;
    onRecord({
      author,
      recordedAt: new Date().toISOString(),
      stance: dispute ? "dispute" : "confirm",
      objection: read("objection") || null,
      followUp: accept
        ? { owner: author, task: read("task"), recipient: read("recipient"), due: read("due") }
        : null,
    });
  }
  return (
    <form onSubmit={save} autoComplete="off">
      <fieldset>
        <legend>{author}, does this capture the discussion?</legend>
        <p>You can confirm the account and still prefer a different outcome.</p>
        <div className="options">
          <label>
            <input
              type="radio"
              required
              name="stance"
              value="confirm"
              onChange={() => setDispute(false)}
            />
            Accurate account
          </label>
          <label>
            <input
              type="radio"
              required
              name="stance"
              value="dispute"
              onChange={() => setDispute(true)}
            />
            I dispute this account
          </label>
        </div>
        <label>
          {dispute ? "What is inaccurate?" : "My remaining objection (optional)"}
          <textarea name="objection" required={dispute} />
        </label>
        <label className="accept">
          <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />I
          personally accept a follow-up
        </label>
        {accept && (
          <div>
            <label>
              What will I check?
              <input name="task" required />
            </label>
            <label>
              Who will I report to?
              <input name="recipient" required />
            </label>
            <label>
              By when?
              <input name="due" type="date" required />
            </label>
          </div>
        )}
        <button className="primary" type="submit">
          Record my account as {author}
        </button>
      </fieldset>
    </form>
  );
}

function Decision({ pair, sample }: { pair: Pair; sample: boolean }) {
  const [earlier, setEarlier] = useState<{ id: number; discussion: Terms; accounts: Account[] }[]>(
    [],
  );
  const [terms, setTerms] = useState<Terms | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  function focus() {
    requestAnimationFrame(() => {
      heading.current?.focus();
      heading.current?.scrollIntoView();
    });
  }
  function propose(event: FormEvent<HTMLFormElement>) {
    const read = fields(event);
    if (!read) return;
    setTerms({
      common: read("common"),
      difference: read("difference"),
      choice: read("choice"),
      reason: read("reason"),
      tradeoff: read("tradeoff"),
      revisit: read("revisit"),
    });
    focus();
  }
  const next = pair[accounts.length];
  const disputed = accounts.some((a) => a.stance === "dispute");
  const status = disputed ? "Disputed account" : "Both confirmed the account";
  const tasks = accounts.flatMap((a) => (a.followUp ? [a.followUp] : []));
  const record = {
    format: "seam-deliberation-v1",
    mode: sample ? "Fictional example" : "Unsigned local exercise",
    authority: "Self-reported accounts only. No GitHub approval or rollout.",
    status,
    question,
    proposal,
    run: bundle.run,
    build: bundle.inputs.build,
    revision: contract.revision,
    originalResponses: pair,
    supersededDrafts: earlier,
    discussion: terms,
    accounts,
    followUp: tasks.length ? tasks : "Unassigned",
  };
  return (
    <section className="discussion">
      <span className="label">
        {terms ? (next ? "Check the account" : "Practice record") : "Discuss together"}
      </span>
      <h2 ref={heading} tabIndex={-1}>
        {!terms
          ? "What can you decide together?"
          : next
            ? `Pass the device to ${next.author}`
            : status}
      </h2>
      {earlier.length > 0 && (
        <details>
          <summary>Earlier drafts and responses ({earlier.length})</summary>
          <p>
            Included in the download. Earlier responses and offers apply only to their own draft.
          </p>
          {earlier.map((draft) => (
            <div key={draft.id}>
              <p>{draft.discussion.choice}</p>
              {draft.accounts.map((a) => (
                <p key={a.author}>
                  {a.author} · {a.stance} · {a.objection || "No objection recorded"}
                </p>
              ))}
            </div>
          ))}
        </details>
      )}
      <form hidden={!!terms} onSubmit={propose} autoComplete="off">
        <p>
          Write a new position together. It can differ from both recommendations. Keep unresolved
          concerns visible.
        </p>
        {Object.entries(prompts).map(([key, label]) => (
          <label key={key}>
            {label}
            <textarea required name={key} />
          </label>
        ))}
        <button type="submit" className="primary">
          Review this account together →
        </button>
      </form>
      {terms && (
        <>
          <dl className="terms">
            {(Object.keys(prompts) as (keyof Terms)[]).map((key) => (
              <div key={key}>
                <dt>{prompts[key]}</dt>
                <dd>{terms[key]}</dd>
              </div>
            ))}
          </dl>
          <button
            type="button"
            onClick={() => {
              setEarlier([...earlier, { id: earlier.length + 1, discussion: terms, accounts }]);
              setTerms(null);
              setAccounts([]);
              focus();
            }}
          >
            Revise and request fresh accounts
          </button>
          {next ? (
            <Personal
              key={next.author}
              author={next.author}
              onRecord={(entry) => {
                setAccounts([...accounts, entry]);
                focus();
              }}
            />
          ) : (
            <>
              <div className="pair">
                {accounts.map((a) => (
                  <article key={a.author} className="panel">
                    <h3>
                      {a.author} · {a.stance === "confirm" ? "Confirmed" : "Disputed"}
                    </h3>
                    <p>{a.objection || "No objection recorded"}</p>
                    <strong>Follow-up</strong>
                    <p>
                      {a.followUp
                        ? `${a.followUp.task} · Report to ${a.followUp.recipient} by ${a.followUp.due}`
                        : "No task accepted"}
                    </p>
                  </article>
                ))}
              </div>
              {!tasks.length && <p className="warning">Follow-up unassigned</p>}
              <p>
                {disputed
                  ? "The account remains disputed. Neither person’s words have been replaced."
                  : "Confirming what happened leaves room for disagreement."}{" "}
                No rollout or GitHub approval is recorded.
              </p>
              <p>
                The file contains both original responses, all earlier drafts and every recorded
                account. Share it only with both participants’ permission.
              </p>
              <a
                className="primary"
                download={`${sample ? "example" : "discussion"}-${bundle.run}.json`}
                href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(record, null, 2))}`}
              >
                Download {sample ? "example" : "discussion"} record ↓
              </a>
              <p>
                Keep the downloaded file. Open it in{" "}
                <a
                  href={hosted ? "/pilot/follow-through/" : "./index.html#history"}
                  target="_blank"
                  rel="noreferrer"
                >
                  Follow-through →
                </a>{" "}
                to record what happens next.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}

export function Together() {
  const [pair, setPair] = useState<Pair | null>(null);
  const [sample, setSample] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  function show(responses: Pair, example: boolean) {
    setSample(example);
    setPair(responses);
    requestAnimationFrame(() => heading.current?.focus());
  }
  async function load(files: File[]) {
    setError("");
    setBusy(true);
    try {
      show(await readPair(files), false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open those files.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {hosted ? (
        <PilotNav sample={sample} />
      ) : (
        <header>
          <div className="wrap line">
            <strong>Seam</strong>
            <span>{sample ? "Fictional example" : "Local pilot · Unsigned"}</span>
            <a href="./index.html" target="_blank" rel="noreferrer">
              Open individual review →
            </a>
          </div>
        </header>
      )}
      <main className="wrap together">
        <span className="label">
          Northline Finance / {sample ? "Example discussion" : "Shared deliberation"}
        </span>
        <h1 ref={heading} tabIndex={-1}>
          {pair
            ? pair[0].choice === pair[1].choice
              ? "Same choice. Same reasons?"
              : "Two different recommendations"
            : "Compare two responses"}
        </h1>
        <p className="lede">
          {question} The agent suggests Compact on desktop and phone. Standard remains the default.
        </p>
        <p className="meta">
          Run {bundle.run} · Agreement rev {contract.revision}
        </p>
        {!complete && (
          <p className="warning">
            Missing evidence or failed checks. Inspect the individual review before deciding.
          </p>
        )}
        {!pair ? (
          <section className="panel intake">
            <h2>Start independently</h2>
            <p>
              Each person should download a response from this same review before reading the
              other’s. Select both JSON files together when you’re ready to share them.
            </p>
            <label>
              Two individual responses
              <input
                disabled={busy}
                type="file"
                multiple
                accept=".json,application/json"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  if (files.length) void load(files);
                }}
              />
            </label>
            {error && (
              <p role="alert" className="warning">
                {error}
              </p>
            )}
            <p>
              Files are read in this tab and never uploaded. Names are self-reported. Reloading
              clears your work.
            </p>
            <button type="button" disabled={busy} onClick={() => show(examples(), true)}>
              Try a fictional pair →
            </button>
          </section>
        ) : (
          <>
            <div className="measurements">
              <strong>Standard → Compact</strong>
              <span>Desktop · {rowComparison("desktop")}</span>
              <span>Phone · {rowComparison("phone")}</span>
            </div>
            <div className="pair">
              {pair.map((r) => (
                <Position key={r.author} response={r} />
              ))}
            </div>
            <aside>
              <strong>{sample ? "Fictional example · " : ""}What the scan leaves open</strong>
              <p>
                {manual.length} checks still need people. Row counts cannot establish error rates.
                Compare the original reasons above before writing the discussion. Each participant
                must accept any follow-up again.
              </p>
              <a href={hosted ? "/brief.md" : "brief.md"} download>
                Download the scan brief ↓
              </a>
            </aside>
            <Decision pair={pair} sample={sample} />
          </>
        )}
      </main>
    </>
  );
}
