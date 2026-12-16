import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  append,
  commitments,
  current,
  decision,
  type Entry,
  exampleJournal,
  importJournal,
  type Journal,
  type Kind,
  taskUpdate,
  updates,
} from "./history-record.ts";
import { PilotNav } from "./pilot-nav.tsx";
import { hosted } from "./responses.ts";
import { type Account, fields, Position, prompts, type Terms } from "./together.tsx";
import "./history.css";

function Discussion({ terms, accounts }: { terms: Terms; accounts: Account[] }) {
  return (
    <>
      <dl>
        {(Object.keys(prompts) as (keyof Terms)[]).map((k) => (
          <div key={k}>
            <dt>{prompts[k]}</dt>
            <dd>{terms[k]}</dd>
          </div>
        ))}
      </dl>
      {accounts.map((a) => (
        <p key={a.author}>
          <strong>
            {a.author} · {a.stance === "confirm" ? "Confirmed" : "Disputed"}
          </strong>{" "}
          · {a.recordedAt}
          <br />
          {a.objection || "No objection recorded"}
          {a.followUp && (
            <>
              <br />
              Accepted {a.followUp.task} · Report to {a.followUp.recipient} by {a.followUp.due}
            </>
          )}
        </p>
      ))}
    </>
  );
}
function Origin({ original: o }: { original: Journal["original"] }) {
  const snapshot = o.originalResponses[0];
  return (
    <details>
      <summary>Original request, evidence and both accounts</summary>
      <h3>{o.question}</h3>
      <p>
        Operations wanted to see more payments while matching invoices. Finance Controls worried
        about similar transfers.
      </p>
      <p>Agent proposal · {o.proposal}</p>
      <p className="meta">
        Run {o.run} · Build {o.build} · Agreement rev {o.revision}
      </p>
      <div className="links">
        <a target="_blank" rel="noreferrer" href={snapshot.request}>
          Original request →
        </a>
        <a target="_blank" rel="noreferrer" href={snapshot.agreement}>
          Agreement →
        </a>
      </div>
      <p>
        {snapshot.automatedEvidenceCompleteAndPassing
          ? "Automated checks passed"
          : "Incomplete evidence or failed checks"}{" "}
        · {snapshot.manualChecksPending.length} manual checks pending at review
      </p>
      {snapshot.coverage.checked.map((id) => (
        <p key={id}>
          {id} ·{" "}
          {snapshot.rowCounts[id] === undefined
            ? "Count unavailable"
            : `${snapshot.rowCounts[id]} full rows`}
        </p>
      ))}
      {snapshot.coverage.notChecked.map((g) => (
        <p key={g.scenario}>
          Not checked · {g.scenario} · {g.reason}
        </p>
      ))}
      <div className="pair">
        {o.originalResponses.map((r) => (
          <Position key={r.author} response={r} />
        ))}
      </div>
      {o.supersededDrafts.map((d) => (
        <details key={d.id}>
          <summary>Superseded draft {d.id}</summary>
          <Discussion terms={d.discussion} accounts={d.accounts} />
        </details>
      ))}
      <h3>{o.status}</h3>
      <Discussion terms={o.discussion} accounts={o.accounts} />
    </details>
  );
}

function Editor({ journal, save }: { journal: Journal; save: (entry: Entry) => void }) {
  const [kind, setKind] = useState<Kind>("Implementation");
  const [actor, setActor] = useState("");
  const tasks = commitments(journal).filter(
    (t) =>
      t.owner === actor &&
      (kind === "Add task evidence" || t.reported === (kind === "Reopen task")),
  );
  const prior = current(journal)?.id ?? 0;
  function submit(event: FormEvent<HTMLFormElement>) {
    const read = fields(event);
    if (!read) return;
    if (kind === "Add task evidence" && !read("evidence").trim()) return;
    const entry: Entry = {
      id: journal.events.length + 1,
      previous: journal.events.length,
      decision: prior,
      at: new Date().toISOString(),
      actor,
      kind,
      note: read("note"),
      evidence: read("evidence"),
    };
    if (decision(kind))
      entry.terms = {
        choice: read("choice"),
        tradeoff: read("tradeoff"),
        revisit: read("revisit"),
      };
    if (taskUpdate(kind)) entry.taskId = read("task");
    if (kind === "Accept follow-up")
      entry.accepted = {
        owner: actor,
        task: read("note"),
        recipient: read("recipient"),
        due: read("due"),
      };
    save(entry);
  }
  return (
    <form onSubmit={submit} autoComplete="off">
      <label>
        Who is recording this?
        <select required value={actor} onChange={(e) => setActor(e.target.value)}>
          <option value="">Choose your own name</option>
          {journal.original.accounts.map((a) => (
            <option key={a.author} value={a.author}>
              {a.author}
            </option>
          ))}
        </select>
      </label>
      <label>
        Type of update
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {updates.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      {taskUpdate(kind) && (
        <label>
          My accepted task
          <select key={actor + kind} name="task" required defaultValue="">
            <option value="">
              {tasks.length ? "Select a task" : "No eligible task for this person"}
            </option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.task} · {t.due}
              </option>
            ))}
          </select>
        </label>
      )}
      {decision(kind) && (
        <>
          <p>
            This records your account of the next decision linked to{" "}
            {prior ? `entry #${prior}` : "the original discussion"}. It cannot confirm another
            person’s agreement.
          </p>
          <label>
            New decision and scope
            <textarea name="choice" required />
          </label>
          <label>
            Tradeoff and who bears it
            <textarea name="tradeoff" required />
          </label>
          <label>
            When should this be reconsidered?
            <input name="revisit" required />
          </label>
        </>
      )}
      <label>
        {decision(kind)
          ? "Why this decision?"
          : kind === "Accept follow-up"
            ? "What will I do?"
            : kind === "Flag for review"
              ? "What warrants reconsideration?"
              : "What happened?"}
        <textarea name="note" required />
      </label>
      {kind === "Accept follow-up" && (
        <>
          <label>
            Who will hear back?
            <input required name="recipient" />
          </label>
          <label>
            Due date
            <input type="date" name="due" required />
          </label>
        </>
      )}
      <label>
        Evidence reference {kind === "Add task evidence" ? "(required)" : "(optional)"}
        <input name="evidence" required={kind === "Add task evidence"} />
      </label>
      <p>
        Entries stay in this tab until downloaded. You can add a correction later. Existing entries
        stay unchanged.
      </p>
      <button className="primary" type="submit">
        Append to history
      </button>
    </form>
  );
}

function Download({ journal }: { journal: Journal }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const href = URL.createObjectURL(
      new Blob([JSON.stringify(journal, null, 2)], { type: "application/json" }),
    );
    setUrl(href);
    return () => URL.revokeObjectURL(href);
  }, [journal]);
  return (
    <a
      className="primary"
      href={url}
      download={`history-${journal.original.run}-${journal.events.length}.json`}
    >
      Download history ↓
    </a>
  );
}
function Ledger({ initial }: { initial: Journal }) {
  const [journal, setJournal] = useState(initial);
  const [problem, setProblem] = useState("");
  const { original: o, events } = journal;
  const latest = current(journal);
  const terms = latest?.terms ?? o.discussion;
  const active = events.filter((e) => e.decision === (latest?.id ?? 0));
  const flag = active.findLast((e) => e.kind === "Flag for review");
  const tasks = commitments(journal);
  const editor = useRef<HTMLHeadingElement>(null);
  const notice = useRef<HTMLHeadingElement>(null);
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  function save(e: Entry) {
    try {
      setJournal(append(journal, e));
      setProblem("");
    } catch {
      setProblem("Could not add this entry. Check the participant, date and task and try again.");
      return;
    }
    requestAnimationFrame(() => {
      notice.current?.focus();
      notice.current?.scrollIntoView();
    });
  }
  return (
    <>
      <span className="label">{o.mode} / Reconciliation</span>
      <h1>{terms.choice}</h1>
      <p className="lede">{latest?.note ?? o.discussion.reason}</p>
      <p>{terms.tradeoff}</p>
      <p className="meta">
        Original discussion · {o.status}{" "}
        {latest && ` · Latest decision reported by ${latest.actor}`}
      </p>
      <div className="links">
        <button
          type="button"
          onClick={() => {
            editor.current?.focus();
            editor.current?.scrollIntoView();
          }}
        >
          Add an update ↓
        </button>
        <Download key={events.length} journal={journal} />
      </div>
      <Origin original={o} />
      <div className="history-grid">
        <section>
          <h2>What changed?</h2>
          <ol className="timeline">
            <li>
              <span className="label">Original discussion</span>
              <h3>{o.discussion.choice}</h3>
              <p className="meta">
                {o.status} · {new Date(o.accounts.at(-1)?.recordedAt ?? "").toLocaleDateString()}
              </p>
              <p>{o.discussion.reason}</p>
              {latest && <p>Revisit · {o.discussion.revisit}</p>}
              {o.accounts.map(
                (a) =>
                  a.objection && (
                    <p key={a.author}>
                      {a.author} · {a.objection}
                    </p>
                  ),
              )}
            </li>
            {events.map((e) => (
              <li key={e.id}>
                <span className="meta">
                  #{e.id} · {e.actor} · {new Date(e.at).toLocaleDateString()}
                </span>
                <h3>{e.kind}</h3>
                {e.terms && (
                  <>
                    <p>
                      Follows {e.decision ? `decision #${e.decision}` : "the original discussion"} ·{" "}
                      {e.terms.choice}
                    </p>
                    <p>{e.terms.tradeoff}</p>
                    <p>Revisit · {e.terms.revisit}</p>
                  </>
                )}
                {e.taskId && <strong>{tasks.find((t) => t.id === e.taskId)?.task}</strong>}
                <p>{e.note}</p>
                {e.accepted && (
                  <p>
                    Report to {e.accepted.recipient} by {e.accepted.due}
                  </p>
                )}
                <p className="meta">
                  {e.evidence ? `Reference · ${e.evidence}` : "No evidence cited"}
                </p>
              </li>
            ))}
          </ol>
        </section>
        <div>
          <section className="panel">
            <span className={flag ? "warning" : "label"}>
              {flag ? "Review requested" : "Reconsideration trigger"}
            </span>
            <h2>{terms.revisit}</h2>
            {flag && (
              <p>
                {flag.actor} · {flag.note}
              </p>
            )}
            {(["Implementation", "Outcome"] as const).map((k) => {
              const entry = active.findLast((e) => e.kind === k);
              return (
                <div key={k}>
                  <h3>{k}</h3>
                  <p>
                    {entry
                      ? `Reported by ${entry.actor} · ${entry.note}`
                      : "No report for this decision"}
                  </p>
                </div>
              );
            })}
          </section>
          <section className="tasks">
            <h2>Follow-up</h2>
            {!tasks.length && <p>Unassigned</p>}
            {tasks.map((t) => (
              <article key={t.id}>
                <span className={!t.reported && t.due < today ? "warning" : "label"}>
                  {t.reported
                    ? "Reported complete"
                    : t.due < today
                      ? "Overdue"
                      : t.due === today
                        ? "Due today"
                        : "Outstanding"}
                </span>
                <h3>
                  {t.owner} · {t.task}
                </h3>
                <p>
                  Report to {t.recipient} by {t.due}
                </p>
                <p className="meta">
                  {t.references.length
                    ? `Evidence cited in ${t.references.map((e) => `#${e.id}`).join(", ")}`
                    : "No task evidence cited"}
                </p>
              </article>
            ))}
          </section>
        </div>
      </div>
      <section className="next">
        <h2 tabIndex={-1} ref={notice}>
          {events.length > initial.events.length
            ? `Entry #${events.length} added. Download to keep it.`
            : "Keep the history"}
        </h2>
        <p>
          The file includes both responses, earlier drafts and all later entries. Share with
          permission. Reloading clears this tab.
        </p>
        <Download key={events.length} journal={journal} />
      </section>
      <h2 ref={editor} tabIndex={-1}>
        Add an update
      </h2>
      <p>
        Names and events are self-reported. Evidence references are unverified. A flag asks for
        review. Only a separate owner decision can change the agreement.
      </p>
      {problem && (
        <p className="warning" role="alert">
          {problem}
        </p>
      )}
      <Editor key={events.length} journal={journal} save={save} />
    </>
  );
}

export function History() {
  const [journal, setJournal] = useState<Journal | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const main = useRef<HTMLElement>(null);
  async function load(file: File) {
    setBusy(true);
    try {
      setJournal(importJournal(await file.text()));
      requestAnimationFrame(() => main.current?.focus());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cannot open file.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {hosted ? (
        <PilotNav />
      ) : (
        <header>
          <div className="wrap line">
            <strong>Seam</strong>
            <span>Follow-through · Offline pilot</span>
            <a href="./index.html" target="_blank" rel="noreferrer">
              Individual review →
            </a>
          </div>
        </header>
      )}
      <main className="wrap together history" ref={main} tabIndex={-1}>
        {journal ? (
          <Ledger initial={journal} />
        ) : (
          <>
            <span className="label">Follow-through / Reconciliation</span>
            <h1>What happened after the decision?</h1>
            <section className="panel intake">
              <h2>Reopen a record</h2>
              <p>
                Choose a V4.6 discussion or a saved history. The file keeps the original scan
                summary. Files stay on this device.
              </p>
              <label>
                Discussion or history JSON
                <input
                  type="file"
                  accept=".json,application/json"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void load(file);
                  }}
                />
              </label>
              {error && (
                <p className="warning" role="alert">
                  {error}
                </p>
              )}
              <p>
                Or follow Sam and Rae through a desktop trial. A reviewer selected the wrong
                transfer. Does that change the decision?
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setJournal(exampleJournal());
                  requestAnimationFrame(() => main.current?.focus());
                }}
              >
                Try the fictional follow-up →
              </button>
            </section>
          </>
        )}
      </main>
    </>
  );
}
