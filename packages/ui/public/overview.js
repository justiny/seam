import { dateTimeLabel, getData, plural, runTime, shortBuild } from "./api.js";
import { el, retryRead } from "./elements.js";
import { title } from "./finding-view.js";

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
  return row(
    title(finding, contracts),
    `${finding.contract} · ${finding.scenario} · ${context}`,
    `/drift.html?finding=${encodeURIComponent(finding.key)}`,
    finding.state,
  );
}

/** Render each source independently so a GitHub outage never hides local evidence. */
class SeamOverview extends HTMLElement {
  connectedCallback() {
    const reviews = el("div", {}, [note("Checking reviews…")]);
    const work = el("div", { class: "seam-stack-6" }, [note("Loading findings…")]);
    const coverage = el("aside", { class: "seam-stack-6", "aria-label": "Scan summary" }, [
      note("Loading coverage…"),
    ]);
    this.replaceChildren(el("div", { class: "seam-stack-6" }, [reviews, work]), coverage);
    /** @type {Promise<Findings>} */
    const findings = getData("/api/findings");
    const reviewTask = this.#reviews(reviews).catch(() =>
      reviews.replaceChildren(
        section("Team reviews", [
          unavailable("GitHub reviews are unavailable. The queue is unknown."),
        ]),
      ),
    );
    const scanTask = this.#scan(coverage, findings).catch(() =>
      coverage.replaceChildren(
        section("Scan coverage", [unavailable("Scan coverage is unavailable.")]),
      ),
    );
    const workTask = this.#work(work, findings).catch(() =>
      work.replaceChildren(section("Team findings", [unavailable("Findings are unavailable.")])),
    );
    void Promise.all([reviewTask, scanTask, workTask]).then(() => this.setAttribute("ready", ""));
  }

  /** @param {HTMLElement} panel */
  async #reviews(panel) {
    /** @type {import("./api.js").Envelope<{github:GitHubStatus,pulls:Pull[]}>} */
    const { data } = await getData("/api/pulls");
    if (data.github.status !== "ok") throw new Error("Unavailable reviews");
    this.closest("seam-shell")?.setAttribute("review-count", String(data.pulls.length));
    if (!data.pulls.length) {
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
      const target = own.length ? mine : team;
      target.push(
        row(
          pull.title,
          `#${pull.number} · ${pull.author} · ${action}`,
          `/contract.html?pull=${pull.number}`,
          own.length ? "needs-person" : "",
        ),
      );
    }
    const sections = [];
    if (mine.length) sections.push(section("Your review is needed", mine));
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
    panel.replaceChildren(section("Team findings", active));
    if (pending.length) panel.append(section("Waiting for verification", rows(pending)));
    if (signed.length) panel.append(section("Signed exceptions and dismissals", rows(signed)));
    if (verified.length)
      panel.append(
        section("Recently verified", [
          ...rows(verified.slice(0, 3)),
          el("seam-button", { href: "/drift.html" }, ["All findings"]),
        ]),
      );
  }

  /** @param {HTMLElement} panel @param {Promise<Findings>} request */
  async #scan(panel, request) {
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
      note(`Build ${shortBuild(latestScan.build)}`),
      el("p", {}, [
        `${plural(data.scenarios.length - missing.length, "scenario")} checked · ${missing.length} not checked`,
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
    coverage.append(el("p", {}, [plural(failures.length, "failing observation")]));
    if (failures.length) {
      const result = await request.catch(() => null);
      if (result?.latestScan?.run === latestScan.run) {
        const covered = result.data.findings.filter(
          (item) => item.failed.run === latestScan.run && item.state === "excepted",
        );
        if (covered.length) coverage.append(note(`${covered.length} covered by signed exceptions`));
      }
    }
    for (const item of manual) {
      const query = new URLSearchParams({
        component: item.contract,
        scenario: item.scenario,
        lens: "structure",
      });
      coverage.append(
        row(item.requirement, item.scenario, `/lenses.html?${query}`, "needs-person"),
      );
    }
    coverage.append(el("seam-button", { href: "/ledger.html" }, ["Scan history"]));
  }
}
customElements.define("seam-overview", SeamOverview);
