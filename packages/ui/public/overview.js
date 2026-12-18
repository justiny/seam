import { dateTimeLabel, getData, plural, runTime, shortBuild } from "./api.js";
import { el, retryRead } from "./elements.js";
import { concern, title } from "./finding-view.js";

/** @typedef {import("../../core/src/findings.ts").Finding} Finding */
/** @typedef {import("../../core/src/contract.ts").Contract} Contract */
/** @typedef {import("../../core/src/state.ts").GitHubStatus} GitHubStatus */
/** @typedef {import("../../core/src/review.ts").PullReview} PullReview */
/** @typedef {{number:number,title:string,author:string}} Pull */
/** @typedef {import("./api.js").Envelope<{github:GitHubStatus, findings:Finding[]}>} Findings */

/** @param {string} text */
const note = (text) => el("p", { class: "seam-muted" }, [text]);
/** @param {string} text */
const unavailable = (text) =>
  el("div", { class: "seam-notice seam-inline" }, [el("p", {}, [text]), retryRead()]);

/** @param {string} heading @param {HTMLElement[]} content */
function section(heading, content) {
  return el("section", { class: "seam-queue" }, [el("h2", {}, [heading]), ...content]);
}

/** @param {string} heading @param {string} detail @param {string} href @param {string} state */
const row = (heading, detail, href, state) =>
  el("seam-row", { heading, detail, href, ...(state ? { state } : {}) });

/** @param {Finding} finding @param {Contract[]} contracts */
function findingRow(finding, contracts) {
  const date = runTime(finding.latest.run);
  const context =
    finding.state === "verified" && date
      ? `Last passed ${dateTimeLabel(date)}`
      : (finding.reason ??
        `Expected ${finding.failed.expected} · Observed ${finding.failed.observed}`);
  return el("seam-row", {
    heading: title(finding, contracts),
    component: finding.contract,
    scenario: finding.scenario,
    detail: context,
    href: `/drift.html?finding=${encodeURIComponent(finding.key)}`,
    state: finding.state,
    ...concern(finding, contracts),
  });
}

/**
 * @param {string} label @param {number} value @param {number} [total]
 * @param {string} [state] How a count above zero reads. Zero is always quiet.
 */
function stat(label, value, total, state) {
  const number = el("dd", {}, [String(value)]);
  if (total !== undefined) number.append(el("small", {}, [`/${total}`]));
  const attributes = { class: "seam-stat" };
  const reads = value ? state : "zero";
  // A count out of a total is coloured only when it is a count of passes.
  if ((total === undefined || state === "pass") && reads)
    Object.assign(attributes, { "data-state": reads });
  return el("div", attributes, [el("dt", {}, [label]), number]);
}

/** How many components one page of a group shows. A library can have hundreds. */
const PAGE = 8;

/** @typedef {{id:string,scenarios:number,pass:number,person:number,excepted:number,fail:number}} Tally */

/**
 * One line per component, not per scenario: a library has a few hundred of the second.
 * @param {import("../../core/src/bundle.ts").Bundle} scan @param {Finding[]} covered
 * @returns {Tally[]}
 */
function tallies(scan, covered) {
  /** @type {Map<string, Tally & {seen:Set<string>}>} */
  const byComponent = new Map();
  for (const o of scan.observations) {
    let tally = byComponent.get(o.contract);
    if (!tally) {
      tally = {
        id: o.contract,
        scenarios: 0,
        pass: 0,
        person: 0,
        excepted: 0,
        fail: 0,
        seen: new Set(),
      };
      byComponent.set(o.contract, tally);
    }
    tally.seen.add(o.scenario);
    if (o.outcome === "pass") tally.pass += 1;
    else if (o.outcome === "needs-person") tally.person += 1;
    else if (o.outcome === "fail") {
      const signed = covered.some(
        (f) =>
          f.scenario === o.scenario &&
          f.contract === o.contract &&
          f.requirement === o.requirement &&
          f.check === o.check,
      );
      if (signed) tally.excepted += 1;
      else tally.fail += 1;
    }
  }
  return [...byComponent.values()].map(({ seen, ...tally }) => ({
    ...tally,
    scenarios: seen.size,
  }));
}

/**
 * Shows a long list a page at a time. Returns the list and, when there is more than one
 * page, the controls that turn it.
 * @param {HTMLElement} list @param {HTMLElement[]} items @param {string} label
 * @returns {HTMLElement[]}
 */
function paged(list, items, label) {
  const pages = Math.ceil(items.length / PAGE);
  if (pages <= 1) {
    list.replaceChildren(...items);
    return [list];
  }
  const position = el("span", { class: "seam-mono seam-muted", "aria-live": "polite" });
  const previous = el("seam-button", {}, ["Previous"]);
  const next = el("seam-button", {}, ["Next"]);
  let page = 0;
  /** @param {number} to */
  const show = (to) => {
    page = Math.min(pages - 1, Math.max(0, to));
    list.replaceChildren(...items.slice(page * PAGE, (page + 1) * PAGE));
    position.textContent = `Page ${page + 1} of ${pages}`;
    previous.toggleAttribute("disabled", page === 0);
    next.toggleAttribute("disabled", page === pages - 1);
  };
  previous.addEventListener("click", () => show(page - 1));
  next.addEventListener("click", () => show(page + 1));
  show(0);
  return [
    list,
    el("nav", { class: "seam-pager", "aria-label": `${label}, pages` }, [previous, position, next]),
  ];
}

/**
 * A group of components that read the same way, a page at a time.
 * @param {string} heading @param {string} state @param {Tally[]} items @param {boolean} open
 */
function bucket(heading, state, items, open) {
  const rows = items.map((tally) =>
    el("div", {}, [
      // One link two lines tall, so the name is a full-size target (INV-10).
      el(
        "a",
        {
          class: "seam-track-name",
          href: `/lenses.html?component=${encodeURIComponent(tally.id)}`,
        },
        [
          el("span", { class: "seam-mono" }, [tally.id]),
          el("span", { class: "seam-muted" }, [plural(tally.scenarios, "scenario")]),
        ],
      ),
      el("seam-track", {
        pass: String(tally.pass),
        "needs-person": String(tally.person),
        excepted: String(tally.excepted),
        fail: String(tally.fail),
      }),
    ]),
  );
  return el(
    "details",
    { class: "seam-bucket", "data-state": state, ...(open ? { open: "" } : {}) },
    [
      el("summary", {}, [
        el("span", { class: "seam-bucket-mark", "aria-hidden": "true" }),
        el("span", {}, [heading]),
        el("span", { class: "seam-mono seam-muted" }, [plural(items.length, "component")]),
      ]),
      ...paged(el("div", { class: "seam-tracks" }), rows, heading),
    ],
  );
}

/**
 * Components grouped by what the latest scan says about them, worst first. The first group
 * with anything in it is open. The rest wait behind their counts.
 * @param {import("../../core/src/bundle.ts").Bundle} scan @param {Finding[]} covered
 */
function distribution(scan, covered) {
  const all = tallies(scan, covered).sort(
    (a, b) => b.fail - a.fail || b.person - a.person || a.id.localeCompare(b.id),
  );
  const groups = [
    { heading: "With failed checks", state: "fail", items: all.filter((t) => t.fail > 0) },
    {
      heading: "Waiting on a manual check",
      state: "needs-person",
      items: all.filter((t) => t.fail === 0 && t.person > 0),
    },
    {
      heading: "Nothing open",
      state: "pass",
      items: all.filter((t) => t.fail === 0 && t.person === 0),
    },
  ].filter(({ items }) => items.length > 0);
  return el(
    "div",
    { class: "seam-buckets" },
    groups.map(({ heading, state, items }, i) => bucket(heading, state, items, i === 0)),
  );
}

/** Render each source independently so a GitHub outage never hides local evidence. */
class SeamOverview extends HTMLElement {
  #headline = el("h1", {}, ["Checking review assignments…"]);
  #summary = el("p", {}, ["Loading findings…"]);

  connectedCallback() {
    const reviews = el("div", {}, [note("Checking reviews…")]);
    const work = el("div", { class: "seam-work" });
    const manual = el("div");
    manual.hidden = true;
    const coverage = el("aside", { class: "seam-stack-6", "aria-label": "Scan summary" }, [
      note("Loading coverage…"),
    ]);
    this.replaceChildren(
      el("header", { class: "seam-hero" }, [this.#headline, this.#summary]),
      coverage,
      el("div", { class: "seam-assignments" }, [reviews, manual]),
      work,
    );
    /** @type {Promise<Findings>} */
    const findings = getData("/api/findings");
    const reviewTask = this.#reviews(reviews).catch(() => {
      this.#headline.textContent = "Review assignments unavailable";
      reviews.replaceChildren(
        section("Team reviews", [
          unavailable("GitHub reviews are unavailable. The queue is unknown."),
        ]),
      );
    });
    const scanTask = this.#scan(coverage, manual, findings).catch(() =>
      coverage.replaceChildren(
        section("Scan coverage", [unavailable("Scan coverage is unavailable.")]),
      ),
    );
    const workTask = this.#work(work, findings).catch(() => {
      this.#summary.textContent = "Findings are unavailable.";
      work.replaceChildren(
        section("Team findings", [unavailable("Could not load the team queue.")]),
      );
    });
    void Promise.all([reviewTask, scanTask, workTask]).then(() => this.setAttribute("ready", ""));
  }

  /** @param {HTMLElement} panel */
  async #reviews(panel) {
    /** @type {import("./api.js").Envelope<{github:GitHubStatus,pulls:Pull[]}>} */
    const { data } = await getData("/api/pulls");
    if (data.github.status !== "ok") throw new Error("Unavailable reviews");
    this.closest("seam-shell")?.setAttribute("review-count", String(data.pulls.length));
    if (!data.pulls.length) {
      this.#headline.textContent = "No reviews waiting";
      panel.replaceChildren(
        section("Team reviews", [note("No open pull requests change a signed file.")]),
      );
      return;
    }
    // Group ownership comes from the base branch. Keep detail reads bounded, and
    // let someone open a review even while the server is still checking signatures.
    panel.replaceChildren(
      section("Team reviews", [
        note("Checking who can review…"),
        ...data.pulls.map((pull) =>
          row(
            pull.title,
            `#${pull.number} · ${pull.author}`,
            `/contract.html?pull=${pull.number}`,
            "",
          ),
        ),
      ]),
    );
    const items = [];
    for (let start = 0; start < data.pulls.length; start += 2) {
      const batch = data.pulls.slice(start, start + 2);
      items.push(
        ...(await Promise.all(
          batch.map(async (pull) => {
            /** @type {import("./api.js").Envelope<PullReview> | null} */
            const result = await getData(`/api/pulls/${pull.number}`).catch(() => null);
            return { pull, review: result?.data };
          }),
        )),
      );
    }
    const focused = panel.querySelector("a:focus")?.getAttribute("href");
    /** @type {HTMLElement[]} */
    const mine = [];
    /** @type {HTMLElement[]} */
    const team = [];
    for (const { pull, review } of items) {
      if (review && (!review.open || !review.signedFiles.length)) continue;
      const missing = review?.signatures.missingGroups ?? [];
      const login = review?.viewer?.login.toLowerCase();
      const signed = review?.groups.some((group) =>
        group.signedBy.some((name) => name.toLowerCase() === login),
      );
      // A missing group on a multi-file review may belong to a different owner set.
      const own =
        login && !signed && review?.signedFiles.length === 1 && review.canSign.allowed
          ? review.canSign.groups.filter((group) => missing.includes(group))
          : [];
      const action = own.length
        ? `Review for ${own.join(", ")}`
        : review?.signatures.satisfied
          ? "Signatures complete"
          : missing.length
            ? `Waiting for ${missing.join(", ")}`
            : "View review";
      const link = row(
        pull.title,
        `#${pull.number} · ${pull.author} · ${action}`,
        `/contract.html?pull=${pull.number}`,
        own.length ? "needs-person" : "",
      );
      if (own.length) {
        link.setAttribute("action", "Review proposal");
        if (own.length === 1 && own[0]) link.setAttribute("concern", own[0]);
        mine.push(link);
      } else team.push(link);
    }
    if (mine.length) {
      this.#headline.replaceChildren(
        `${plural(mine.length, "review")} `,
        el("span", { "data-state": "needs-person" }, [
          mine.length === 1 ? "needs you" : "need you",
        ]),
      );
    } else {
      this.#headline.textContent = items.some((item) => !item.review?.viewer)
        ? "Review assignments unconfirmed"
        : "Team reviews";
    }
    const sections = [];
    if (mine.length)
      sections.push(
        section("Your review is needed", [el("div", { class: "seam-grid seam-actions" }, mine)]),
      );
    if (items.some((item) => !item.review))
      team.unshift(
        unavailable("Some review details are unavailable. Assignments may be incomplete."),
      );
    else if (items.some((item) => !item.review?.viewer))
      team.unshift(note("GitHub could not confirm your identity. Showing team reviews."));
    if (team.length) sections.push(section("Team reviews", team));
    if (!sections.length)
      sections.push(section("Team reviews", [note("No open pull requests change a signed file.")]));
    panel.className = "seam-stack-6";
    panel.replaceChildren(...sections);
    if (focused)
      [...panel.querySelectorAll("a")]
        .find((link) => link.getAttribute("href") === focused)
        ?.focus({ preventScroll: true });
  }

  /** @param {HTMLElement} panel @param {Promise<Findings>} request */
  async #work(panel, request) {
    /** @type {[Findings,import("./api.js").Envelope<Contract[]>]} */
    const [result, contracts] = await Promise.all([request, getData("/api/contracts")]);
    const { findings, github } = result.data;
    if (!result.latestScan) {
      this.#summary.textContent = "Waiting for the first scan.";
      panel.replaceChildren(
        section("Team findings", [note("Findings will appear after the first scan.")]),
      );
      return;
    }
    const open = findings.filter((item) => item.state === "open");
    const pending = findings.filter((item) => item.state === "change-pending");
    const signed = findings.filter(
      (item) => item.state === "excepted" || item.state === "dismissed",
    );
    const verified = findings
      .filter((item) => item.state === "verified")
      .sort((a, b) => b.latest.run.localeCompare(a.latest.run));
    /** @param {Finding[]} items */
    const rows = (items) => items.map((item) => findingRow(item, contracts.data));
    const active = rows(open);
    if (github.status !== "ok") {
      active.unshift(
        unavailable(
          "Pending fixes could not be checked. Some open findings may already have a pull request.",
        ),
      );
    } else {
      this.closest("seam-shell")?.setAttribute("drift-count", String(open.length));
      if (!active.length) active.push(note("No open findings in the available evidence."));
    }
    const summary = [
      github.status === "ok" ? plural(open.length, "open finding") : "Pending fixes unconfirmed",
    ];
    if (pending.length) summary.push(`${plural(pending.length, "change")} awaiting verification`);
    const exceptions = signed.filter((item) => item.state === "excepted").length;
    if (exceptions) summary.push(plural(exceptions, "signed exception"));
    if (signed.length > exceptions) summary.push(plural(signed.length - exceptions, "dismissal"));
    this.#summary.textContent = summary.join(" · ");
    // A library can have dozens open. The Findings screen folds and filters them all.
    const notices = active.filter((node) => node.localName !== "seam-row");
    const found = active.filter((node) => node.localName === "seam-row");
    panel.replaceChildren(
      section("Team findings", [
        ...notices,
        ...paged(el("div", { class: "seam-paged" }), found, "Team findings"),
      ]),
    );
    if (pending.length) panel.append(section("Waiting for verification", rows(pending)));
    if (signed.length) panel.append(section("Signed exceptions and dismissals", rows(signed)));
    if (verified.length) {
      const recent = el("details", verified.length === 1 ? { open: "" } : {}, [
        el("summary", {}, [plural(Math.min(verified.length, 3), "recent pass", "recent passes")]),
        ...rows(verified.slice(0, 3)),
      ]);
      panel.append(
        section("Recently verified", [
          recent,
          el("seam-button", { href: "/drift.html" }, ["All findings"]),
        ]),
      );
    }
  }

  /** @param {HTMLElement} panel @param {HTMLElement} handTests @param {Promise<Findings>} request */
  async #scan(panel, handTests, request) {
    /** @type {import("./api.js").Envelope<{scenarios:{id:string,checked:boolean,reason?:string}[]}>} */
    const { latestScan, data } = await getData("/api/coverage");
    if (!latestScan) {
      panel.replaceChildren(
        section("Scan coverage", [
          note("No scan yet. Run npx seam pull to import deployed scans."),
        ]),
      );
      return;
    }
    const missing = data.scenarios.filter((s) => !s.checked);
    const coverage = section("Scan coverage", [
      el("div", { class: "seam-inline seam-muted" }, [
        note(`Build ${shortBuild(latestScan.build)}`),
        el("p", {}, [
          `${plural(data.scenarios.length - missing.length, "scenario")} checked · ${missing.length} not checked`,
        ]),
      ]),
      ...missing.map((s) =>
        row(s.id, s.reason ?? "No reason recorded", "/drift.html#not-checked", "not-checked"),
      ),
    ]);
    panel.replaceChildren(coverage);
    /** @type {import("./api.js").Envelope<import("../../core/src/bundle.ts").Bundle> | null} */
    const bundle = await getData("/api/bundles/latest").catch(() => null);
    if (!bundle || bundle.data.run !== latestScan.run) {
      coverage.append(unavailable("Results for this scan are unavailable."));
      return;
    }
    const observations = bundle.data.observations;
    const failures = observations.filter((o) => o.outcome === "fail");
    const manual = observations.filter((o) => o.outcome === "needs-person");
    // One quiet line under the bars: the build, what ran and what failed.
    const footer = el("div", { class: "seam-inline seam-muted seam-scan-meta" }, [
      ...(coverage.querySelector(".seam-inline")?.children ?? []),
      el("p", {}, [plural(failures.length, "failing observation")]),
    ]);
    coverage.querySelector(".seam-inline")?.remove();
    coverage.append(footer);
    const result = failures.length ? await request.catch(() => null) : null;
    const covered =
      result?.latestScan?.run === latestScan.run
        ? result.data.findings.filter(
            (item) => item.failed.run === latestScan.run && item.state === "excepted",
          )
        : [];
    if (covered.length) footer.append(note(`${covered.length} covered by signed exceptions`));
    const stats = el("dl", { class: "seam-grid seam-stats" }, [
      stat("Manual checks due", manual.length, undefined, "needs-person"),
      stat("Failed checks", failures.length),
      stat("Scenarios checked", data.scenarios.length - missing.length, data.scenarios.length),
      stat(
        "Checks passed",
        observations.filter((o) => o.outcome === "pass").length,
        observations.length,
        "pass",
      ),
    ]);
    coverage.querySelector("h2")?.after(stats, distribution(bundle.data, covered));
    const cards = el("div", { class: "seam-grid seam-actions" });
    if (manual.length) {
      handTests.hidden = false;
      handTests.append(section("Manual checks for the team", [cards]));
    }
    // An agreement may say which owner group a manual check speaks to. Without the
    // agreements the card falls back to the usual group for its kind.
    /** @type {Contract[]} */
    const contracts = await getData("/api/contracts").then(
      (answer) => /** @type {Contract[]} */ (answer.data),
      () => [],
    );
    for (const item of manual) {
      const query = new URLSearchParams({
        component: item.contract,
        scenario: item.scenario,
        lens: "structure",
      });
      cards.append(
        el("seam-row", {
          heading: item.requirement.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()),
          action: "Inspect requirement",
          component: item.contract,
          scenario: item.scenario,
          href: `/lenses.html?${query}`,
          state: "needs-person",
          ...concern(item, contracts),
        }),
      );
    }
    footer.append(el("a", { class: "seam-link", href: "/ledger.html" }, ["Scan history"]));
  }
}
customElements.define("seam-overview", SeamOverview);
