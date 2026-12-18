// The Findings screen: what disagrees, and why each finding is in the state it is in. Read only.

import { agreementLink } from "./agreement-links.js";
import { dateTimeLabel, fileUrl, getData, plural, runTime, shortBuild } from "./api.js";
import { el, retryRead } from "./elements.js";
import { concern, groups, measurements, property, sameProperty, title } from "./finding-view.js";

/** @typedef {import("../../core/src/findings.ts").Finding} Finding */
/** @typedef {import("../../core/src/contract.ts").Contract} Contract */
/** @typedef {import("../../core/src/state.ts").GitHubStatus} GitHubStatus */
/** @typedef {{ id: string, checked: boolean, reason?: string }} ScenarioCoverage */

/** Findings that still need someone come first. */
const ORDER = ["open", "change-pending", "excepted", "dismissed", "verified"];

/** What each kind of check looks at, in a person's words. */
const KINDS = {
  "token-binding": "Binding in source",
  "style-equals-token": "Rendered style",
  "min-size": "Rendered size",
  "max-count": "Count",
  "largest-text": "Largest text",
  "accessible-name": "Accessible name",
  axe: "axe",
  manual: "Manual check",
};

/** @param {string} check */
const kindLabel = (check) =>
  Object.hasOwn(KINDS, check) ? KINDS[/** @type {keyof typeof KINDS} */ (check)] : check;

/** @param {string} run */
function runLabel(run) {
  const time = runTime(run);
  return time === null ? run : dateTimeLabel(time);
}

/**
 * @param {string} term
 * @param {(Node | string)[]} value
 */
const fact = (term, value) => el("div", {}, [el("dt", {}, [term]), el("dd", {}, value)]);

/** @param {Finding[]} items */
const openCount = (items) => items.filter((item) => item.state === "open").length;

/** @param {Finding[]} items */
const components = (items) => new Set(items.map((item) => item.contract)).size;

/** Whether a set of findings began together. Timing is evidence, not a cause.
 * @param {Finding[]} items */
function began(items) {
  const runs = new Set(items.map((item) => item.firstFailedRun));
  const [only] = runs;
  return runs.size === 1 && only !== undefined
    ? `All first failed in the same scan, ${runLabel(only)}.`
    : `They first failed in ${runs.size} different scans.`;
}

/** @param {string} text */
const notice = (text) => el("p", { class: "seam-notice" }, [text]);

/** `<seam-drift>`: a list of findings and the detail of one, chosen by `?finding=<key>`. */
export class SeamDrift extends HTMLElement {
  connectedCallback() {
    this.replaceChildren(el("p", { class: "seam-muted seam-pad" }, ["Loading findings…"]));
    void this.#load();
  }

  async #load() {
    try {
      /** @type {[import("./api.js").Envelope<{ github: GitHubStatus, findings: Finding[] }>, import("./api.js").Envelope<{ scenarios: ScenarioCoverage[] }>, import("./api.js").Envelope<Contract[]>]} */
      const [findings, coverage, contracts] = await Promise.all([
        getData("/api/findings"),
        getData("/api/coverage"),
        getData("/api/contracts"),
      ]);
      const latest = findings.latestScan;
      if (latest && findings.data.github.status === "ok") {
        const open = findings.data.findings.filter((f) => f.state === "open");
        this.closest("seam-shell")?.setAttribute("drift-count", String(open.length));
      }
      /** @type {import("./api.js").Envelope<import("../../core/src/bundle.ts").Bundle> | null} */
      const bundle = latest ? await getData("/api/bundles/latest").catch(() => null) : null;
      this.#render(
        findings,
        coverage.data.scenarios,
        contracts.data,
        bundle?.data.run === latest?.run ? (bundle?.data.observations ?? []) : [],
      );
    } catch (error) {
      this.replaceChildren(
        el("div", { class: "seam-pad" }, [
          notice(`Findings could not be read: ${error instanceof Error ? error.message : error}`),
          retryRead(),
        ]),
      );
    }
  }

  /**
   * @param {import("./api.js").Envelope<{ github: GitHubStatus, findings: Finding[] }>} envelope
   * @param {ScenarioCoverage[]} scenarios
   * @param {Contract[]} contracts
   * @param {import("../../core/src/bundle.ts").Observation[]} observations
   */
  #render(envelope, scenarios, contracts, observations) {
    const { github } = envelope.data;
    const findings = [...envelope.data.findings].sort(
      (a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.key.localeCompare(b.key),
    );
    const grouped = groups(findings, contracts);
    const active = grouped.filter((items) => items.some((item) => item.state !== "verified"));
    // The same failure in several components folds into one entry. Every finding keeps its link.
    const shared = measurements(active)
      .map((sets) => ({ sets, items: sets.flat() }))
      .sort((a, b) => openCount(b.items) - openCount(a.items) || b.items.length - a.items.length);
    const wanted = new URLSearchParams(location.search).get("finding");
    const selected =
      wanted === null ? findings[0] : findings.find((finding) => finding.key === wanted);
    const unchecked = scenarios.filter((scenario) => !scenario.checked);
    const checked = scenarios.length - unchecked.length;

    const open = findings.filter((f) => f.state === "open").length;
    const verified = findings.filter((f) => f.state === "verified").length;
    const heading = !envelope.latestScan
      ? "Waiting for the first scan"
      : github.status !== "ok"
        ? "Pending fixes unconfirmed"
        : open
          ? plural(open, "open finding")
          : unchecked.length
            ? "Scan coverage incomplete"
            : "No open findings";
    const summary = [
      ...(shared.length
        ? [
            `${openCount(shared.flatMap((group) => group.items))} open in ${plural(shared.length, "shared measurement")}`,
          ]
        : []),
      plural(findings.length, "recorded finding"),
      `${verified} verified`,
      plural(findings.filter((f) => f.state === "excepted").length, "signed exception"),
      `${plural(unchecked.length, "scenario")} not checked`,
    ];
    const hero = el("header", { class: "seam-hero" }, [
      el("h1", {}, [heading]),
      el("p", {}, [
        envelope.latestScan ? summary.join(" · ") : "A later passing scan verifies a fix.",
      ]),
    ]);
    const list = el("aside", { class: "seam-split-list seam-card", "aria-label": "Finding list" });
    if (github.status !== "ok" && envelope.latestScan !== null) {
      list.append(
        notice(
          'GitHub pull requests are unavailable. A finding with a pending fix may appear as "open".',
        ),
        retryRead(),
      );
    }

    if (envelope.latestScan === null) {
      // Nothing scanned is not the same as nothing wrong.
      list.append(notice("No scan yet. Nothing has been checked, so nothing is known."));
    } else if (findings.length === 0) {
      list.append(
        notice(
          unchecked.length === 0
            ? `No finding has been recorded. ${plural(checked, "scenario")} checked.`
            : `No finding has been recorded in the ${plural(checked, "scenario")} checked. ${plural(unchecked.length, "scenario was", "scenarios were")} not checked, so this is not a clean result.`,
        ),
      );
    } else {
      const passed = grouped.filter((items) => items.every((item) => item.state === "verified"));
      /** @param {Finding[][]} sets */
      const entries = (sets) =>
        sets.map((items) => {
          const rows = items.map((finding) => {
            const row = el("seam-row", {
              heading: title(finding, contracts),
              component: finding.contract,
              scenario: finding.scenario,
              state: finding.state,
              href: `?finding=${encodeURIComponent(finding.key)}`,
              ...concern(finding, contracts),
            });
            row.addEventListener("click", (event) => {
              if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                history.replaceState({ row: finding.key, top: scrollY }, "");
              }
            });
            if (finding === selected) row.setAttribute("current", "");
            return row;
          });
          return el("li", { class: "seam-finding-group" }, [
            ...(items.length > 1
              ? [el("span", { class: "seam-label" }, ["Related checks · same scan"])]
              : []),
            ...rows,
          ]);
        });
      const folded = new Set(shared.flatMap((group) => group.sets));
      const rows = el("ul", { class: "seam-list", "aria-label": "Findings" }, [
        ...shared.map(({ sets, items }) => {
          const [first] = items;
          const counts = ORDER.map((state) => ({
            state,
            count: items.filter((item) => item.state === state).length,
          })).filter(({ count }) => count > 0);
          const fold = el("details", {}, [
            el("summary", {}, [
              el("span", { class: "seam-label" }, [
                `Same measurement · ${plural(components(items), "component")}`,
              ]),
              el("strong", {}, [
                `Expected ${first?.failed.expected}, observed ${first?.failed.observed}`,
              ]),
              el("span", { class: "seam-mono" }, [
                `${kindLabel(first?.check ?? "")} · ${first?.requirement}`,
              ]),
              el("span", {}, [
                `${counts.map(({ state, count }) => `${count} ${state.replace("-", " ")}`).join(" · ")}. ${began(items)}`,
              ]),
            ]),
            el("ul", { class: "seam-list" }, entries(sets)),
          ]);
          if (wanted !== null && selected && items.includes(selected))
            fold.setAttribute("open", "");
          return el("li", { class: "seam-measure" }, [fold]);
        }),
        ...entries(active.filter((items) => !folded.has(items))),
      ]);
      if (passed.length) {
        const count = passed.flat().length;
        const more = el("details", {}, [
          el("summary", {}, [plural(count, "verified finding")]),
          el("ul", { class: "seam-list" }, entries(passed)),
        ]);
        if (selected && passed.some((items) => items.includes(selected)))
          more.setAttribute("open", "");
        rows.append(el("li", {}, [more]));
      }
      list.append(rows);
    }

    if (unchecked.length > 0 && envelope.latestScan !== null) {
      list.append(
        el("section", { "aria-labelledby": "not-checked" }, [
          el("h2", { id: "not-checked", class: "seam-label" }, ["Not checked in the latest scan"]),
          el(
            "ul",
            { class: "seam-list" },
            unchecked.map((scenario) =>
              el("li", {}, [
                el("seam-row", {
                  heading: scenario.id,
                  detail: scenario.reason ?? "",
                  state: "not-checked",
                }),
              ]),
            ),
          ),
        ]),
      );
    }

    const page = el("div", { class: "seam-split" }, [list]);
    if (selected !== undefined)
      page.append(
        this.#detail(
          selected,
          grouped.find((items) => items.includes(selected)) ?? [selected],
          shared.find((group) => group.items.includes(selected))?.items ?? [],
          contracts,
          github,
          observations,
        ),
      );
    if (wanted !== null && !selected) {
      list.prepend(
        el("p", { class: "seam-notice", id: "missing", tabindex: "-1" }, [
          "This finding is unavailable. Choose another finding from the list.",
        ]),
      );
    }
    this.replaceChildren(hero, page);
    const navigation = /** @type {PerformanceNavigationTiming | undefined} */ (
      performance.getEntriesByType("navigation")[0]
    );
    const returning = navigation?.type === "back_forward" && history.state?.row;
    const row =
      returning &&
      [...list.querySelectorAll("seam-row")].find(
        (item) => item.getAttribute("href") === `?finding=${encodeURIComponent(returning)}`,
      );
    if (row) {
      row.closest("details")?.setAttribute("open", "");
      scrollTo(0, history.state.top);
      row.querySelector("a")?.focus({ preventScroll: true });
    } else if (location.hash === "#not-checked" && wanted === null) {
      const missing = this.querySelector("h2#not-checked");
      if (missing instanceof HTMLElement) {
        missing.tabIndex = -1;
        missing.focus();
        missing.scrollIntoView();
      }
    } else if (wanted !== null) {
      const heading = this.querySelector("#finding, #missing");
      if (heading instanceof HTMLElement) {
        heading.focus({ preventScroll: true });
        const stacked = heading.getBoundingClientRect().top >= list.getBoundingClientRect().bottom;
        heading.scrollIntoView({ block: stacked ? "start" : "nearest" });
      }
    }
    // Says the screen is ready, for tests and for anything else that waits on it.
    this.setAttribute("ready", "");
  }

  /**
   * @param {Finding} finding
   * @param {Finding[]} related
   * @param {Finding[]} same findings elsewhere that measured the same, with this one
   * @param {Contract[]} contracts
   * @param {GitHubStatus} github
   * @param {import("../../core/src/bundle.ts").Observation[]} observations
   */
  #detail(finding, related, same, contracts, github, observations) {
    const target = property(finding, contracts);
    const mine = target ? `${target.part} ${target.property}` : null;
    const passes = observations.filter(
      (item) => item.outcome === "pass" && sameProperty(item, finding, contracts),
    );

    const detail = el(
      "section",
      { class: "seam-split-detail seam-card", "aria-labelledby": "finding" },
      [
        el("div", { class: "seam-stack-1" }, [
          el("span", { class: "seam-label" }, [
            `${finding.contract} · ${kindLabel(finding.check)}`,
          ]),
          el("h2", { id: "finding", tabindex: "-1", class: "seam-title" }, [
            title(finding, contracts),
          ]),
          el("span", { class: "seam-mono" }, [finding.requirement]),
          el("seam-status", { state: finding.state, badge: "" }),
        ]),
        el("p", { class: "seam-why" }, this.#why(finding, github)),
      ],
    );
    if (same.length) {
      detail.append(
        el("p", { class: "seam-muted", id: "same" }, [
          `This measurement repeats. ${plural(same.length, "finding")} in ${plural(components(same), "component")} have the same expected and observed values. ${began(same)} That is a match in what was measured, not an established cause.`,
        ]),
      );
    }
    const actions = el("div", { class: "seam-inline" }, [
      agreementLink(finding.contract, finding.requirement, finding.scenario),
    ]);
    if (finding.pullRequest !== undefined) {
      actions.append(
        el("div", {}, [
          el("seam-button", { href: finding.pullRequest.url }, [
            `Open pull request #${finding.pullRequest.number}`,
          ]),
        ]),
      );
    }

    detail.append(
      el("div", { class: "seam-pair" }, [
        el("div", {}, [
          el("span", { class: "seam-label" }, ["Expected"]),
          el("span", { class: "seam-value" }, [finding.failed.expected]),
          el("span", { class: "seam-muted" }, [
            `Agreement revision ${finding.failed.contractRevision}`,
          ]),
        ]),
        el("div", {}, [
          el("span", { class: "seam-label" }, ["Observed"]),
          el("span", { class: "seam-value" }, [finding.failed.observed]),
          el("span", { class: "seam-muted" }, [`Build ${shortBuild(finding.failed.build)}`]),
        ]),
      ]),
      el("dl", { class: "seam-facts" }, [
        fact("Scenario", [finding.scenario]),
        fact("Build", [shortBuild(finding.failed.build)]),
        fact("First failed", [runLabel(finding.firstFailedRun)]),
        fact("Last failed", [runLabel(finding.failed.run)]),
        fact("Latest observation", [
          `${finding.latest.outcome === "pass" ? "Pass" : "Fail"} on build ${shortBuild(finding.latest.build)}, ${runLabel(finding.latest.run)}`,
        ]),
      ]),
    );

    detail.append(actions);
    const caption =
      mine === null ? "Observations" : `Observations of ${mine} in ${finding.scenario}`;
    detail.append(
      el("div", { class: "seam-scroll", role: "region", tabindex: "0", "aria-label": caption }, [
        // Explicit roles keep the table readable to assistive technology when it stacks on a phone.
        el("table", { class: "seam-table seam-table-stack", role: "table" }, [
          el("caption", { class: "seam-label" }, [caption]),
          el("thead", { role: "rowgroup" }, [
            el(
              "tr",
              { role: "row" },
              ["Check", "Expected", "Observed", "Evidence", "State"].map((heading) =>
                el("th", { scope: "col", role: "columnheader" }, [heading]),
              ),
            ),
          ]),
          el(
            "tbody",
            { role: "rowgroup" },
            related.map((other) =>
              el("tr", { role: "row" }, [
                el("th", { scope: "row", role: "rowheader" }, [kindLabel(other.check)]),
                el("td", { class: "seam-mono", role: "cell", "data-label": "Expected" }, [
                  other.failed.expected,
                ]),
                el("td", { class: "seam-mono", role: "cell", "data-label": "Observed" }, [
                  other.failed.observed,
                ]),
                el("td", { class: "seam-mono seam-path", role: "cell", "data-label": "Evidence" }, [
                  other.failed.evidence ?? "None recorded",
                ]),
                el("td", { role: "cell", "data-label": "State" }, [
                  el("seam-status", { state: other.state }),
                ]),
              ]),
            ),
          ),
        ]),
      ]),
    );

    if (passes.length) {
      detail.append(
        el("section", { class: "seam-stack-2" }, [
          el("h3", { class: "seam-label" }, ["Passing checks in the latest scan"]),
          ...passes.map((item) =>
            el("p", {}, [`${kindLabel(item.check)} · ${item.observed} · ${item.requirement}`]),
          ),
        ]),
      );
    }
    const evidence = finding.failed.evidence;
    const figure = el("div", { class: "seam-stack-2" }, [
      el("span", { class: "seam-label" }, ["Evidence"]),
    ]);
    if (evidence === undefined) {
      figure.append(el("p", { class: "seam-muted" }, ["None recorded."]));
    } else if (evidence.endsWith(".png")) {
      const image = el("img", {
        class: "seam-evidence",
        src: fileUrl(
          `/evidence/${encodeURIComponent(finding.failed.run)}/${encodeURIComponent(evidence)}`,
        ),
        alt: `Screenshot of ${finding.contract} in ${finding.scenario}, from the scan that last failed`,
      });
      // Screenshots are kept beside the bundle. A machine that has not pulled them has none.
      image.addEventListener("error", () => {
        image.replaceWith(
          el("p", { class: "seam-muted" }, [
            `The screenshot ${evidence} is not on this machine. Run "seam pull" to fetch it.`,
          ]),
        );
      });
      figure.append(image);
    } else {
      figure.append(el("p", { class: "seam-mono" }, [evidence]));
    }
    detail.append(figure);
    return detail;
  }

  /**
   * Why the finding is in its state, in a sentence.
   * @param {Finding} finding
   * @param {GitHubStatus} github
   * @returns {string[]}
   */
  #why(finding, github) {
    switch (finding.state) {
      case "open":
        if (github.status !== "ok")
          return ["The last check failed. Seam could not check GitHub for a pending fix."];
        return ["The last check failed, and no open pull request names this finding."];
      case "change-pending":
        return [
          `Pull request #${finding.pullRequest?.number ?? "?"} names this finding. It is verified only when a later scan passes.`,
        ];
      case "verified":
        return [
          `A later scan passed, on build ${shortBuild(finding.latest.build)}. The values below are from the scan that last failed.`,
        ];
      case "excepted":
        return [`The last check failed. A signed exception covers it: ${finding.reason ?? ""}`];
      case "dismissed":
        return [
          `The last check failed. It is signed off as a measurement error: ${finding.reason ?? ""}`,
        ];
      default:
        return [];
    }
  }
}

customElements.define("seam-drift", SeamDrift);
