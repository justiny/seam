import { type FormEvent, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { money, payments } from "./data.ts";
import { PilotNav } from "./pilot-nav.tsx";
import { hosted } from "./responses.ts";
import "./review.css";

import { History } from "./history.tsx";
import {
  agreement,
  automated,
  build,
  bundle,
  choices,
  complete,
  contract,
  counts,
  manual,
  proposal,
  question,
  request,
  responseRecord,
  scenarios,
} from "./responses.ts";
import { Together } from "./together.tsx";

function Evidence() {
  const [phone, setPhone] = useState(location.hash === "#phone");
  const pair = scenarios.filter((s) => s.id.endsWith(phone ? "-phone" : "-desktop"));
  function change(next: boolean) {
    setPhone(next);
    location.replace(next ? "#phone" : "#desktop");
  }
  return (
    <section className="panel">
      <div className="line">
        <h2>Full rows in view</h2>
        <div className="switch">
          <button type="button" aria-pressed={!phone} onClick={() => change(false)}>
            Desktop
          </button>
          <button type="button" aria-pressed={phone} onClick={() => change(true)}>
            Phone
          </button>
        </div>
      </div>
      <div aria-live="polite">
        <p className="meta">Chromium · {pair[0]?.viewport} CSS px · Before scrolling</p>
        {pair.map((s) => {
          const checked = bundle.coverage.checked.includes(s.id);
          const count = checked ? counts[s.id] : undefined;
          const standard = s.fixture === "payments-standard";
          return (
            <div className="metric" key={s.id}>
              <div className="line">
                <strong>{standard ? "Standard" : "Compact"}</strong>
                <b>
                  {count === undefined
                    ? checked
                      ? "Unavailable"
                      : "Not checked"
                    : `${count} of ${payments.length}`}
                </b>
              </div>
              {count !== undefined && (
                <div className="cells" aria-hidden="true">
                  {payments.map((p, i) => (
                    <i
                      key={p.id}
                      className={i < count ? (standard ? "current" : "proposed") : ""}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p>
        Extra rows can reduce scrolling. We don’t know whether people work faster or pick the wrong
        payment more often.
      </p>
    </section>
  );
}

function Checks() {
  return (
    <section className="checks">
      <h2>What the scan establishes</h2>
      <p className="meta">
        Build {build.slice(0, 7)} · Agreement rev {contract.revision} ·{" "}
        {bundle.coverage.checked.length} of {scenarios.length} scenarios checked
      </p>
      <details open={!complete}>
        <summary>
          {complete
            ? `${automated.length} automated checks passed`
            : "Check failures or missing evidence"}
        </summary>
        {scenarios.map((s) => (
          <div key={s.id}>
            <h3>
              {s.id} · {s.viewport}
            </h3>
            {bundle.coverage.notChecked
              .filter((g) => g.scenario === s.id)
              .map((g) => (
                <p key={g.scenario}>Not checked · {g.reason}</p>
              ))}
            {bundle.coverage.checked.includes(s.id) && counts[s.id] === undefined && (
              <p>Row count unavailable</p>
            )}
            {automated
              .filter((o) => o.scenario === s.id)
              .map((o) => (
                <p key={o.requirement}>
                  <strong>
                    {o.outcome} · {o.requirement}
                  </strong>
                  <br />
                  Expected {o.expected} · Observed {o.observed}
                </p>
              ))}
          </div>
        ))}
      </details>
      <details>
        <summary>{manual.length} checks still need people</summary>
        <ul>
          {manual.map((r) => (
            <li key={r.id}>{r.statement}</li>
          ))}
        </ul>
      </details>
      <details>
        <summary>Who can change the agreement?</summary>
        {Object.entries(contract.owners).map(([role, names]) => (
          <p key={role}>
            {role} · {names.map((n) => `@${n}`).join(", ")}
          </p>
        ))}
        <p>
          One account can cover all three concerns. Agents can propose a change. Only the owners can
          authorize it through a separate pull request.
        </p>
      </details>
      <div className="links">
        <a href={agreement} target="_blank" rel="noreferrer">
          Agreement →
        </a>
        <a href={hosted ? "/brief.md" : "brief.md"} download>
          Scan brief ↓
        </a>
        <a href={`${bundle.run}.json`} download>
          Raw scan ↓
        </a>
      </div>
    </section>
  );
}

function Response() {
  const [follow, setFollow] = useState(false);
  const [record, setRecord] = useState<ReturnType<typeof responseRecord> | null>(null);
  const preview = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const read = (name: string) => String(fields.get(name) ?? "");
    for (const input of event.currentTarget.querySelectorAll<
      HTMLInputElement | HTMLTextAreaElement
    >("input[required],textarea[required]")) {
      if (!input.value.trim()) {
        input.setCustomValidity("Enter your own response.");
        input.reportValidity();
        return;
      }
    }
    setRecord(responseRecord(read, follow));
    requestAnimationFrame(() => preview.current?.focus());
  }

  return (
    <section id="response" tabIndex={-1}>
      <span className="label">Your judgment</span>
      <h2>Where would you use Compact?</h2>
      <p>
        Try a response as yourself. This stays in this tab until you download it. Reloading clears
        it. Nothing is sent to GitHub or applied to the product.
      </p>
      <form
        ref={form}
        hidden={!!record}
        onSubmit={prepare}
        autoComplete="off"
        onInput={(e) => {
          if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
            e.target.setCustomValidity("");
        }}
      >
        <fieldset>
          <legend>Choose one recommendation</legend>
          <div className="options">
            {choices.map((choice) => (
              <label key={choice}>
                <input type="radio" name="choice" value={choice} required />
                {choice}
              </label>
            ))}
          </div>
        </fieldset>
        <label>
          Your name or alias
          <input required name="author" />
        </label>
        <label>
          Why this choice, and who bears the downside?
          <textarea name="reason" required />
        </label>
        <details>
          <summary>What shaped your recommendation? (optional)</summary>
          <label>
            Which priority matters most?
            <input name="priority" />
          </label>
          <label>
            What evidence did you use?
            <textarea name="evidence" />
          </label>
          <label>
            What remains uncertain?
            <textarea name="uncertainty" />
          </label>
        </details>
        <label>
          Unresolved disagreement (optional)
          <textarea name="reservation" />
        </label>
        <label>
          What would make you reconsider?
          <input required name="revisit" />
        </label>
        <label className="accept">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
          I’ll take responsibility for follow-up
        </label>
        {follow ? (
          <div>
            <label>
              What will you check?
              <input required name="task" />
            </label>
            <label>
              Who will hear back?
              <input required name="recipient" />
            </label>
            <label>
              By when?
              <input type="date" required name="due" />
            </label>
          </div>
        ) : (
          <p>Follow-up unassigned</p>
        )}
        <button className="primary" type="submit">
          Preview my response →
        </button>
      </form>
      {record && (
        <div className="panel">
          <h3 ref={preview} tabIndex={-1}>
            Unsigned practice response · {record.author}
          </h3>
          <h2>{record.choice}</h2>
          <strong>Reason and tradeoff</strong>
          <p>{record.reason}</p>
          {record.priority && <p>Priority · {record.priority}</p>}
          {record.evidence && <p>Evidence · {record.evidence}</p>}
          {record.uncertainty && <p>Uncertainty · {record.uncertainty}</p>}
          <strong>Unresolved disagreement</strong>
          <p>{record.reservation || "None recorded"}</p>
          <strong>Reconsider when</strong>
          <p>{record.revisit}</p>
          <strong>Follow-up</strong>
          <p>
            {record.followUp
              ? `${record.author} · ${record.followUp.task} · Report to ${record.followUp.recipient} by ${record.followUp.due}`
              : "Unassigned"}
          </p>
          <p>
            Run {bundle.run} · {complete ? "Automated checks passed" : "Evidence gaps or failures"}{" "}
            · Manual checks pending
          </p>
          <div className="links">
            <button
              type="button"
              onClick={() => {
                setRecord(null);
                requestAnimationFrame(() =>
                  form.current?.querySelector<HTMLInputElement>("input:checked")?.focus(),
                );
              }}
            >
              Edit response
            </button>
            <a
              className="primary"
              download={`response-${bundle.run}-${record.preparedAt.replace(/\D/g, "")}.json`}
              href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(record, null, 2))}`}
            >
              Download response ↓
            </a>
          </div>
        </div>
      )}
    </section>
  );
}

function Review() {
  return (
    <>
      {hosted ? (
        <PilotNav />
      ) : (
        <header>
          <div className="wrap line">
            <strong>Seam</strong>
            <span>Local pilot · Fictional team</span>
            <a
              href={hosted ? "/follow-through/" : "./index.html#history"}
              target="_blank"
              rel="noreferrer"
            >
              Follow-through →
            </a>
            <a
              href={hosted ? "/compare/" : "./index.html#together"}
              target="_blank"
              rel="noreferrer"
            >
              Compare responses →
            </a>
            <button
              type="button"
              onClick={() => {
                const section = document.getElementById("response");
                section?.focus();
                section?.scrollIntoView();
              }}
            >
              Try a response ↓
            </button>
          </div>
        </header>
      )}
      <main className="wrap">
        <span className="label">Northline Finance / Reconciliation</span>
        <h1>{question}</h1>
        <p className="lede">
          An agent suggests replacing Standard with Compact. Try both layouts, then explain your
          recommendation. This exercise leaves the agreement unchanged.
        </p>
        {hosted && (
          <div className="links">
            <button
              className="primary"
              type="button"
              onClick={() => {
                const target = document.getElementById("response");
                target?.focus();
                target?.scrollIntoView();
              }}
            >
              Try a response ↓
            </button>
            <span className="meta">Practice only · Responses stay in your browser</span>
          </div>
        )}
        {!complete && (
          <p className="warning">
            This run has failures or missing evidence. Inspect the scan before responding.
          </p>
        )}
        <div className="grid">
          <div>
            <section className="story">
              <h2>Why this came up</h2>
              <h3>Operations</h3>
              <p>An analyst wants to see more payments at once while matching invoices.</p>
              <h3>Agent proposal</h3>
              <p>{proposal}</p>
              <h3>Finance Controls</h3>
              <p>
                Three payments are for $4,820. Two even share a payer. Will reviewers still catch a
                one-digit difference in the invoice reference?
              </p>
              <a href={request} target="_blank" rel="noreferrer">
                Original request on GitHub →
              </a>
            </section>
            <section className="trial">
              <h2>Try the same task twice</h2>
              <p>
                Find the transfer for Atlas Supply North, invoice INV-1048. Which detail helped you
                rule out the other two?
              </p>
              {payments
                .filter((p) => p.amount === 482000)
                .map((p) => (
                  <div className="payment" key={p.id}>
                    <span>{p.party}</span>
                    <span>{p.reference}</span>
                    <span>{money(p.amount)}</span>
                  </div>
                ))}
              <div className="links">
                {["Standard", "Compact"].map((name) => (
                  <a
                    className="launch"
                    key={name}
                    target="_blank"
                    rel="noreferrer"
                    href={`${hosted ? "/practice/" : "practice/index.html"}?fixture=payments-${name.toLowerCase()}`}
                  >
                    Try {name} →
                  </a>
                ))}
              </div>
              <p className="meta">
                Each opens a fresh practice batch in another tab at your current window size. Return
                here to respond.
              </p>
            </section>
          </div>
          <div>
            <Evidence />
            <Checks />
          </div>
        </div>
        <Response />
        <section className="next">
          <h2>Ready to compare?</h2>
          <p>
            Each person should download their own response before seeing the other’s. Bring both
            files from this review to the same device.
          </p>
          <a
            className="launch"
            href={hosted ? "/compare/" : "./index.html#together"}
            target="_blank"
            rel="noreferrer"
          >
            Compare two responses →
          </a>
        </section>
      </main>
    </>
  );
}
const root = document.getElementById("root");
if (
  hosted &&
  location.pathname === "/" &&
  /^#(overview|findings|components|reviews|history|research)(\/|$)/.test(location.hash)
) {
  location.replace("/checkout/" + location.hash);
} else if (root)
  createRoot(root).render(
    (hosted ? location.pathname === "/follow-through/" : location.hash === "#history") ? (
      <History />
    ) : (hosted ? location.pathname === "/compare/" : location.hash === "#together") ? (
      <Together />
    ) : (
      <Review />
    ),
  );
