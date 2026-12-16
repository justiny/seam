// The History screen: the ledger of signed changes, reviews and scans, newest first, so a
// person can see why the current state exists. Read only.

import { agreementLink, returnLink, scanLink } from "./agreement-links.js";
import { dayLabel, getData, plural, shortBuild, timeLabel } from "./api.js";
import { el, retryRead } from "./elements.js";

import { savedRecords } from "./saved-records.js";

/** @typedef {ReturnType<typeof import("../../core/src/decisions.ts").readDecisions> & {captureFailure:boolean}} Archive */
/** @typedef {import("../../server/src/index.ts").LedgerEntry} LedgerEntry */
/** @typedef {import("../../core/src/state.ts").GitHubStatus} GitHubStatus */

const SHARED = "shared";

/** Who an entry is by: a person, or a script or agent. */
const WHO = [
  { id: "all", label: "Everyone" },
  { id: "people", label: "People" },
  { id: "automated", label: "Scripts and agents" },
];

const REVIEWS = {
  APPROVED: "Approved",
  CHANGES_REQUESTED: "Requested changes on",
  COMMENTED: "Commented on",
  DISMISSED: "Had a review dismissed on",
};

/** @param {LedgerEntry} entry */
function automated(entry) {
  if (entry.kind === "scan" || entry.kind === "delegated") return true;
  if (entry.kind === "review") return entry.bot;
  return entry.author.endsWith("[bot]");
}

/**
 * The components a signed change touches. A file that belongs to no one component, such as
 * the scenarios, counts as shared. Git lists no files for a merge commit, so it has no scope.
 * @param {string[]} files
 */
function scopesOfFiles(files) {
  const scopes = new Set();
  for (const file of files) {
    const match = /^\.seam\/(?:contracts\/([^/]+)\.json|attestations\/([^/]+)\/)/.exec(file);
    scopes.add(match?.[1] ?? match?.[2] ?? SHARED);
  }
  return scopes;
}

/** `<seam-ledger>`: every entry, with filters for scope and for people or automation. */
export class SeamLedger extends HTMLElement {
  /** @type {LedgerEntry[]} */
  #entries = [];
  /** @type {Archive} */
  #archive = { records: [], unreadable: 0, captureFailure: false };
  /** Scopes of the changes each pull request carried, so its reviews share them. */
  /** @type {Map<number, Set<string>>} */
  #pullScopes = new Map();
  #view = "decisions";
  #commit = "";
  /** @type {number | undefined} */
  #pull;
  #scope = "all";
  #who = "all";
  /** @type {HTMLElement | undefined} */
  #clearCommit;
  /** @type {HTMLElement | undefined} */
  #list;
  /** @type {HTMLElement | undefined} */
  #summary;

  connectedCallback() {
    this.replaceChildren(el("p", { class: "seam-muted" }, ["Loading activity…"]));
    void this.#load();
  }

  async #load() {
    try {
      /** @type {import("./api.js").Envelope<{ reviews: GitHubStatus, entries: LedgerEntry[], archive:Archive }>} */
      const envelope = await getData("/api/ledger");
      this.#entries = envelope.data.entries;
      this.#archive = envelope.data.archive;
      for (const entry of this.#entries) {
        if (entry.kind !== "change" || entry.pullRequest === undefined) continue;
        const scopes = this.#pullScopes.get(entry.pullRequest.number) ?? new Set();
        for (const scope of scopesOfFiles(entry.files)) scopes.add(scope);
        this.#pullScopes.set(entry.pullRequest.number, scopes);
      }
      this.#build(Object.keys(envelope.contractRevision), envelope.data.reviews);
    } catch (error) {
      this.replaceChildren(
        el("p", { class: "seam-notice" }, [
          `History could not be read: ${error instanceof Error ? error.message : error}`,
        ]),
        retryRead(),
      );
    }
  }

  /**
   * @param {LedgerEntry} entry
   * @returns {Set<string> | "every"}
   */
  #scopes(entry) {
    // A scan checks every contract, so it belongs to each component.
    if (entry.kind === "scan") return "every";
    if (entry.kind === "change") return scopesOfFiles(entry.files);
    // A merge under a rule changes code, never a signed file.
    if (entry.kind === "delegated") return new Set([SHARED]);
    if (entry.proposal) return scopesOfFiles(entry.proposal.files);
    return this.#pullScopes.get(entry.pullRequest.number) ?? new Set([SHARED]);
  }

  /**
   * @param {string[]} contracts
   * @param {GitHubStatus} reviews
   */
  #build(contracts, reviews) {
    const query = new URLSearchParams(location.search);
    this.#view =
      query.get("view") === "saved"
        ? "saved"
        : query.get("view") === "activity"
          ? "activity"
          : "decisions";
    this.#commit = query.get("commit") ?? "";
    const change = this.#entries.find(
      (entry) =>
        (entry.kind === "change" || entry.kind === "delegated") && entry.commit === this.#commit,
    );
    this.#pull = change && change.kind !== "scan" ? change.pullRequest?.number : undefined;
    const scopes = [
      { id: "all", label: "All" },
      ...contracts.sort().map((id) => ({ id, label: id })),
      { id: SHARED, label: "Shared files" },
    ];
    const asked = { scope: query.get("scope"), who: query.get("who") };
    if (scopes.some((scope) => scope.id === asked.scope)) this.#scope = asked.scope ?? "all";
    if (WHO.some((who) => who.id === asked.who)) this.#who = asked.who ?? "all";

    /**
     * @param {string} label
     * @param {{ id: string, label: string }[]} options
     * @param {() => string} current
     * @param {(id: string) => void} choose
     */
    const filter = (label, options, current, choose) => {
      const group = el(
        "div",
        {
          class: label === "View" ? "seam-tablist history-views" : "seam-filter",
          role: "group",
          "aria-label": label,
        },
        label === "View" ? [] : [el("span", { class: "seam-label" }, [label])],
      );
      const buttons = options.map((option) => {
        const button = el("seam-button", { variant: "quiet" }, [option.label]);
        button.addEventListener("click", () => {
          choose(option.id);
          sync();
          this.#show();
        });
        return button;
      });
      const sync = () => {
        buttons.forEach((button, i) => {
          button.setAttribute("pressed", String(options[i]?.id === current()));
        });
      };
      sync();
      group.append(...buttons);
      return group;
    };

    this.#list = el("div", { class: "seam-stack-6" });
    this.#summary = el("p", { class: "seam-muted", role: "status" });
    const page = el("div", { class: "seam-stack-6" }, [
      ...returnLink(query.get("from")),
      el("div", { class: "history-heading" }, [
        el("h1", {}, ["History"]),
        filter(
          "View",
          [
            { id: "decisions", label: "Decisions" },
            { id: "activity", label: "All activity" },
            { id: "saved", label: "Saved records" },
          ],
          () => this.#view,
          (id) => {
            this.#view = id;
          },
        ),
      ]),
      el("div", { class: "history-filters" }, [
        filter(
          "Scope",
          scopes,
          () => this.#scope,
          (id) => {
            this.#scope = id;
          },
        ),
        filter(
          "By",
          WHO,
          () => this.#who,
          (id) => {
            this.#who = id;
          },
        ),
      ]),
    ]);
    if (this.#commit) {
      this.#clearCommit = el("a", { class: "seam-button" }, ["Clear commit filter"]);
      const linked =
        this.#pull !== undefined &&
        this.#entries.some(
          (entry) => entry.kind === "review" && entry.pullRequest.number === this.#pull,
        );
      page.append(
        el("div", { class: "history-context" }, [
          el("p", {}, [
            linked
              ? `Commit ${shortBuild(this.#commit)} and reviews on #${this.#pull}. Reviews apply to the commits shown. A merge alone cannot verify implementation.`
              : `No live review linked to commit ${shortBuild(this.#commit)}. Authorization cannot be established here.`,
          ]),
          this.#clearCommit,
        ]),
      );
    }
    if (reviews.status !== "ok") {
      page.append(
        el("p", { class: "seam-notice" }, [
          "GitHub reviews are unavailable. Signed changes and scans are still listed.",
        ]),
        retryRead(),
      );
    }
    if (this.#archive.unreadable || this.#archive.captureFailure)
      page.append(
        el("p", { class: "seam-notice" }, [
          "Some local decision records could not be saved or read. Check seam-decisions/ before relying on this history.",
        ]),
      );
    const missing = this.#archive.records.some(
      ({ evidence: e }) =>
        e.kind === "association" &&
        (!this.#commit || e.commit === this.#commit) &&
        !this.#entries.some(
          (entry) =>
            (entry.kind === "change" || entry.kind === "delegated") &&
            entry.commit === e.commit &&
            entry.pullRequest?.url === e.url,
        ),
    );
    if (missing)
      page.append(
        el("p", { class: "seam-muted" }, [
          "A previously linked pull request is unavailable. Saved records preserve earlier evidence.",
        ]),
      );
    page.append(this.#summary, this.#list);
    this.replaceChildren(page);
    this.#show();
    this.setAttribute("ready", "");
  }

  #show() {
    if (this.#list === undefined || this.#summary === undefined) return;
    const shown = this.#entries.filter((entry) => {
      if (
        this.#view === "decisions" &&
        (entry.kind === "scan" ||
          (entry.kind === "review" &&
            !["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(entry.state)))
      )
        return false;
      if (
        this.#commit &&
        (entry.kind === "scan" ||
          (entry.kind === "review"
            ? entry.pullRequest.number !== this.#pull
            : entry.commit !== this.#commit))
      )
        return false;
      const scopes = this.#scopes(entry);
      const inScope =
        this.#scope === "all" ||
        (scopes === "every" ? this.#scope !== SHARED : scopes.has(this.#scope));
      const byWho = this.#who === "all" || (this.#who === "automated") === automated(entry);
      return inScope && byWho;
    });

    // The address keeps the filters, so a filtered view can be reloaded or shared.
    const query = new URLSearchParams();
    if (this.#view !== "decisions") query.set("view", this.#view);
    if (this.#commit) query.set("commit", this.#commit);
    const from = new URLSearchParams(location.search).get("from");
    if (from) query.set("from", from);
    if (this.#scope !== "all") query.set("scope", this.#scope);
    if (this.#who !== "all") query.set("who", this.#who);
    const search = query.toString();
    history.replaceState(null, "", search === "" ? location.pathname : `?${search}`);

    if (this.#clearCommit) {
      query.delete("commit");
      this.#clearCommit.setAttribute("href", location.pathname + (query.size ? `?${query}` : ""));
    }

    if (this.#view === "saved") {
      const rows = savedRecords(
        this.#archive.records,
        this.#commit,
        this.#scope,
        this.#who,
        scopesOfFiles,
      );
      this.#summary.textContent = rows.length
        ? `${plural(rows.length, "local record")}. Snapshots can repeat reviews and cannot authorize changes.`
        : "No local evidence for this selection. A decision may have happened before capture.";
      this.#list.replaceChildren(...rows);
      return;
    }
    this.#summary.textContent =
      shown.length === this.#entries.length
        ? `${plural(shown.length, "entry", "entries")}.`
        : `${shown.length} of ${plural(this.#entries.length, "entry", "entries")} shown.`;

    /** @type {Map<string, LedgerEntry[]>} */
    const days = new Map();
    for (const entry of shown) {
      const day = dayLabel(new Date(entry.time));
      days.set(day, [...(days.get(day) ?? []), entry]);
    }
    this.#list.replaceChildren(
      ...(shown.length === 0
        ? [el("p", { class: "seam-muted" }, ["Nothing here for this filter."])]
        : [...days].map(([day, entries]) =>
            el("section", {}, [
              el("h2", { class: "seam-day" }, [day]),
              el(
                "ul",
                { class: "seam-list seam-list-flush" },
                entries.map((entry) => this.#entry(entry)),
              ),
            ]),
          )),
    );
  }

  /** @param {LedgerEntry} entry */
  #entry(entry) {
    const scopes = this.#scopes(entry);
    const scope =
      scopes === "every"
        ? "all components"
        : scopes.size === 0
          ? "merge commit"
          : [...scopes].map((s) => (s === SHARED ? "shared files" : s)).join(", ");
    const time = new Date(entry.time);

    let actor = "";
    let text = "";
    let detail = "";
    /** @type {{ number: number, url: string } | undefined} */
    let pull;
    if (entry.kind === "scan") {
      actor = `Scanner (${entry.runner})`;
      text = `Scanned build ${shortBuild(entry.build)}.`;
      detail = `${plural(entry.checked, "scenario")} checked, ${entry.notChecked} not checked, ${plural(entry.failed, "failing observation")}.`;
    } else if (entry.kind === "review") {
      actor = entry.login;
      const verb = Object.hasOwn(REVIEWS, entry.state)
        ? REVIEWS[/** @type {keyof typeof REVIEWS} */ (entry.state)]
        : `Left a review (${entry.state.toLowerCase()}) on`;
      text = `${verb} pull request #${entry.pullRequest.number}.`;
      detail =
        entry.commit === null
          ? "Reviewed commit unavailable."
          : `At commit ${shortBuild(entry.commit)}.`;
      if (entry.proposal)
        detail += entry.proposal.open ? " Proposal still open." : " Closed without merging.";
      pull = entry.pullRequest;
    } else if (entry.kind === "delegated") {
      actor = entry.author;
      text =
        entry.signedBy === null
          ? `Merged naming rule ${entry.rule}. The branch held no such rule then.`
          : `Merged under rule ${entry.rule}, signed by ${entry.signedBy.join(" and ")}.`;
      detail = `Commit ${shortBuild(entry.commit)}. Nobody signed this merge itself.`;
      pull = entry.pullRequest;
    } else {
      actor = entry.author;
      text = entry.subject;
      detail =
        entry.files.length === 0
          ? `Commit ${shortBuild(entry.commit)}.`
          : `Commit ${shortBuild(entry.commit)} changed ${entry.files.join(", ")}.`;
      pull = entry.pullRequest;
    }

    const body = el("div", { class: "seam-entry-body" }, [
      el("span", { class: "seam-entry-who" }, [
        el("strong", {}, [actor]),
        el("span", { class: "seam-muted" }, [`· ${scope}`]),
      ]),
      el("span", { class: "history-action" }, [text]),
    ]);
    if (detail !== "") body.append(el("span", { class: "seam-row-detail" }, [detail]));
    if (entry.kind === "scan") body.append(el("div", {}, [scanLink(entry.run)]));
    if (entry.kind === "change" || entry.kind === "review") {
      const links = el("div", { class: "seam-inline" });
      if (
        scopes !== "every" &&
        !(this.#commit && new URLSearchParams(location.search).has("from"))
      ) {
        for (const component of scopes)
          if (component !== SHARED) links.append(agreementLink(component));
      }
      if (entry.kind === "review")
        links.append(
          el("seam-button", { href: `/contract.html?pull=${entry.pullRequest.number}` }, [
            "Review details",
          ]),
        );
      if (links.childElementCount) body.append(links);
    }
    // A person is a round mark, a script or agent a dashed square (V3 history).
    const initials = actor
      .replace(/\[bot\]$|\(.*?\)/g, "")
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join("");
    const item = el("li", { class: "seam-entry", "data-kind": entry.kind }, [
      el("div", { class: "history-stamp" }, [
        el("time", { class: "seam-entry-time", datetime: entry.time }, [timeLabel(time)]),
        el("span", { class: "seam-label" }, [
          {
            change: "Commit",
            review: "Review",
            delegated: "By rule",
            scan: "Scan",
          }[entry.kind],
        ]),
        ...(automated(entry) ? [el("span", { class: "seam-muted" }, ["Automated"])] : []),
      ]),
      el(
        "span",
        {
          class: "seam-author",
          "aria-hidden": "true",
          ...(automated(entry) ? { "data-automated": "" } : {}),
        },
        [initials.length === 1 ? actor.replace(/\[bot\]$/, "").slice(0, 2) : initials],
      ),
      body,
    ]);
    if (pull !== undefined) {
      item.append(el("seam-button", { href: pull.url }, [`Pull request #${pull.number}`]));
    }
    return item;
  }
}

customElements.define("seam-ledger", SeamLedger);
