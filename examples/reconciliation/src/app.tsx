import "@carbon/styles/css/styles.css";
import "./app.css";
import {
  ArrowRight,
  Checkmark,
  CheckmarkFilled,
  Close,
  Document,
  Pause,
  Reset,
  Search,
  Undo,
  WarningAlt,
} from "@carbon/icons-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@carbon/react";
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { discrepancies, invoices, money, type Payment, payments } from "./data.ts";

interface Entry {
  invoice: string;
  payment: Payment;
  reason: string;
}

function App() {
  const [log, setLog] = useState<Entry[]>([]);
  const [selected, select] = useState<Payment>();
  const initialCompact = new URLSearchParams(location.search).get("fixture") === "payments-compact";
  const [compact, density] = useState(initialCompact);
  const [query, search] = useState("");
  const [holding, hold] = useState(false);
  const [reason, explain] = useState("");
  const detail = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const invoice = invoices[log.length];
  const matched = log.filter((e) => !e.reason);
  const remaining = payments.filter((p) => !log.some((e) => e.payment.id === p.id));
  const rows = remaining.filter((p) =>
    [p.party, p.id, p.reference, money(p.amount).replaceAll(",", "")]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().replaceAll(",", "").toLowerCase()),
  );
  const issues = invoice && selected ? discrepancies(invoice, selected) : [];
  function choose(p?: Payment) {
    hold(false);
    explain("");
    const previous = selected;
    select(p);
    if (p) {
      requestAnimationFrame(() => detail.current?.focus());
    } else if (!p && previous) {
      document.getElementById(previous.id)?.focus();
    }
  }
  function move(next: Entry[]) {
    setLog(next);
    choose();
    search("");
    requestAnimationFrame(() => title.current?.focus());
  }
  function record() {
    if (!selected || !invoice || (holding ? !reason.trim() : issues.length > 0)) return;
    move([
      ...log,
      { invoice: invoice.reference, payment: selected, reason: holding ? reason.trim() : "" },
    ]);
  }
  return (
    <>
      <header>
        <span className="brand">
          <span aria-hidden="true" className="mark" />
          Northline <span className="unit">Finance</span>
        </span>
        <span className="sandbox">Fictional data</span>
        <button
          type="button"
          className="reset"
          onClick={() => {
            density(initialCompact);
            move([]);
          }}
        >
          Reset batch <Reset />
        </button>
      </header>
      <main data-seam="reconciliation">
        <div className="intro">
          <div>
            <p className="eyebrow">Accounts receivable / May 12, 2026</p>
            <h1 ref={title} tabIndex={-1}>
              Payment reconciliation
            </h1>
            <p>Match each invoice to an incoming payment. Hold uncertain matches for review.</p>
          </div>
          <div className="progress" role="status">
            <b>
              {log.length} of {invoices.length} reviewed
            </b>
            <div aria-hidden="true">
              {invoices.map((i, n) => (
                <span key={i.reference} className={n < log.length ? "done" : ""} />
              ))}
            </div>
            {matched.length} matched · {log.length - matched.length} on hold
          </div>
        </div>
        {invoice ? (
          <div className="workspace">
            <aside ref={detail} tabIndex={-1} aria-label="Invoice comparison">
              <section className="invoice">
                <div className="line">
                  <span>
                    <Document /> Invoice {log.length + 1} of {invoices.length}
                  </span>
                  <b>{invoice.reference}</b>
                </div>
                <h2>{invoice.party}</h2>
                <p className="amount">
                  {money(invoice.amount)} <small>USD</small>
                </p>
              </section>
              <section className={selected ? "comparison" : "comparison prompt"} aria-live="polite">
                {selected ? (
                  <>
                    <div className="line">
                      <h3>Payment {selected.id}</h3>
                      <button
                        type="button"
                        className="clear"
                        aria-label="Clear selection"
                        onClick={() => choose()}
                      >
                        <Close size={20} />
                      </button>
                    </div>
                    <dl>
                      {[
                        ["Payer", selected.party],
                        ["Reference", selected.reference || "Missing"],
                        ["Amount", money(selected.amount)],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <p className={issues.length ? "warning" : "ok"}>
                      {issues.length ? <WarningAlt size={20} /> : <CheckmarkFilled size={20} />}
                      {issues.length ? issues.join(" · ") : "All three fields agree"}
                    </p>
                    {holding ? (
                      <>
                        <label htmlFor="reason">What needs checking?</label>
                        <textarea
                          id="reason"
                          rows={3}
                          maxLength={250}
                          value={reason}
                          onChange={(e) => explain(e.target.value)}
                        />
                        <button
                          className="primary"
                          type="button"
                          disabled={!reason.trim()}
                          onClick={record}
                        >
                          Confirm hold <Pause />
                        </button>
                        <button
                          className="secondary"
                          type="button"
                          onClick={() => {
                            hold(false);
                            requestAnimationFrame(() => detail.current?.focus());
                          }}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="primary"
                          onClick={record}
                          disabled={issues.length > 0}
                        >
                          Match payment <Checkmark />
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            hold(true);
                            requestAnimationFrame(() => document.getElementById("reason")?.focus());
                          }}
                        >
                          Hold for review <Pause />
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <h3>Choose a payment</h3>
                    <p>Check the payer, reference and amount against this invoice.</p>
                    <p className="hint">
                      Two payments can have the same amount. If a reference is missing, record what
                      needs checking.
                    </p>
                  </>
                )}
              </section>
              <p className="note">Practice only. Reload to clear this session.</p>
            </aside>
            <section className="queue" aria-labelledby="incoming">
              <div className="line toolbar">
                <h2 id="incoming">
                  Incoming payments <span>{rows.length}</span>
                </h2>
                <fieldset className="switch" aria-label="Row density">
                  {["Standard", "Compact"].map((label, n) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={compact === Boolean(n)}
                      onClick={() => density(Boolean(n))}
                    >
                      {label}
                    </button>
                  ))}
                </fieldset>
              </div>
              <div className="search">
                <Search size={20} />
                <input
                  type="search"
                  aria-label="Search payments"
                  placeholder="Search payer, reference, ID or amount"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    select(undefined);
                    hold(false);
                    explain("");
                  }}
                />
              </div>
              <Table
                size={compact ? "sm" : "lg"}
                aria-labelledby="incoming"
                data-density={compact ? "compact" : "standard"}
              >
                <TableHead>
                  <TableRow>
                    {["Date", "Payer", "Reference", "Amount"].map((h) => (
                      <TableHeader key={h}>{h}</TableHeader>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((p) => (
                    <TableRow key={p.id} isSelected={selected === p} data-seam-part={p.id}>
                      <TableCell>May {p.day}</TableCell>
                      <TableCell>
                        <button
                          type="button"
                          id={p.id}
                          data-seam-part={`compare-${p.id.toLowerCase()}`}
                          className="pick"
                          aria-pressed={selected === p}
                          onClick={() => choose(p)}
                        >
                          <span className="cds--visually-hidden">Compare </span>
                          <span className="radio" aria-hidden="true" />
                          <span>
                            {p.party}{" "}
                            <small>
                              {p.id}
                              <span className="mobile">
                                {" "}
                                · {p.reference || "Missing reference"} · May {p.day}
                              </span>
                            </small>
                            <span className="cds--visually-hidden"> {money(p.amount)}</span>
                          </span>
                        </button>
                      </TableCell>
                      <TableCell>
                        {p.reference || <span className="missing">Missing</span>}
                      </TableCell>
                      <TableCell>{money(p.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {!rows.length && (
                <div className="empty">
                  No payments found.
                  <button type="button" onClick={() => search("")}>
                    Clear search
                  </button>
                </div>
              )}
            </section>
          </div>
        ) : (
          <section className="finish">
            <CheckmarkFilled size={32} />
            <div>
              <h2>Batch reviewed</h2>
              <p>{log.length - matched.length} on hold for follow-up. No money was moved.</p>
            </div>
          </section>
        )}
        {log.length > 0 && (
          <section className="history">
            <div className="line">
              <h2>Batch history</h2>
              <button type="button" onClick={() => move(log.slice(0, -1))}>
                <Undo /> Undo last
              </button>
            </div>
            <ol>
              {log.map((e) => (
                <li key={e.invoice}>
                  <strong>{e.reason ? "On hold" : "Matched"}</strong> {e.invoice} <ArrowRight />{" "}
                  {e.payment.id} · {e.payment.party} · {money(e.payment.amount)}{" "}
                  {e.reason && <p>{e.reason}</p>}
                </li>
              ))}
            </ol>
          </section>
        )}
      </main>
    </>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
