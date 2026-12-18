// The Components screen: one component seen three ways. Canvas shows a scenario, Structure maps
// parts to requirements and tokens, Code shows the source with the lines a check pointed at.
// Below them, a form drafts a change as a JSON Patch and saves it on this machine.

import { agreementLink, statement } from "./agreement-links.js";
import {
  dateTimeLabel,
  getData,
  plural,
  postData,
  READ_ONLY,
  readOnly,
  runTime,
  shortBuild,
} from "./api.js";
import { el, SeamTabs } from "./elements.js";

/** @typedef {import("../../server/src/index.ts").LensesData} LensesData */
/** @typedef {import("../../core/src/contract.ts").Contract} Contract */
/** @typedef {import("../../core/src/contract.ts").Requirement} Requirement */
/** @typedef {import("../../core/src/proposal.ts").SavedProposal} SavedProposal */
/** @typedef {import("../../core/src/patch.ts").PatchOperation} PatchOperation */

const LENSES = ["canvas", "structure", "code"];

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

/** What a form field is called, by the requirement field it edits. */
const FIELDS = {
  part: "Part",
  property: "Property",
  token: "Token",
  selector: "Selector",
  max: "Maximum",
  width: "Minimum width (px)",
  height: "Minimum height (px)",
  than: "Larger than (comma separated)",
  pattern: "Name pattern",
  statement: "Statement",
};

let nextId = 0;
/** @param {string} prefix */
const uid = (prefix) => `${prefix}-${++nextId}`;

/**
 * @param {string} term
 * @param {string} value
 */
const fact = (term, value) => el("div", {}, [el("dt", {}, [term]), el("dd", {}, [value])]);

/** One result per signed requirement and scenario. An exception still counts as a failure;
 * its row reads Excepted, as the finding does.
 * @param {LensesData} data @param {Requirement} requirement @param {string} id */
function result(data, requirement, id) {
  const { scan, contract } = data;
  const scenario = data.scenarios.find((s) => s.id === id);
  const matches = data.observations.filter(
    (o) =>
      o.contract === contract.id &&
      o.requirement === requirement.id &&
      o.check === requirement.kind &&
      o.scenario === id,
  );
  const observation = matches.length === 1 ? matches[0] : undefined;
  const change = data.history[requirement.id]?.[0];
  const time = scan && runTime(scan.run);
  let reason = "";
  if (!scenario?.checked) reason = scenario?.reason || "Scenario not checked";
  else if (!scan || scan.revision !== contract.revision) reason = "No matching agreement revision";
  else if (change && (!time || time.getTime() <= Date.parse(change.time)))
    reason = "Scan does not follow the recorded change";
  else if (!observation)
    reason = matches.length
      ? "Multiple observations for this check"
      : "No observation in the latest scan";
  if (reason || !observation)
    return {
      id,
      state: scenario?.checked ? "Unverified" : "not-checked",
      expected: "",
      observed: "",
      note: reason,
    };
  const excepted =
    observation.outcome === "fail" &&
    contract.exceptions?.some(
      (e) => e.requirement === requirement.id && (!e.scenario || e.scenario === id),
    );
  const pending = observation.outcome === "pass" && scan?.pending;
  return {
    id,
    state: pending ? "pending" : observation.outcome,
    expected: observation.expected,
    observed: observation.observed,
    note: excepted ? "Covered by a signed exception" : pending ? "Rollout pending" : "",
    excepted,
  };
}

/** @param {LensesData} data @param {ReturnType<typeof result>[]} results */
function summary(data, results) {
  const line = el("p", { class: "seam-component-summary" });
  if (!data.scan || !results.length) {
    line.textContent = data.scan ? "No checks recorded." : "No scan results available.";
    return line;
  }
  const passed = results.filter((r) => r.state === "pass").length;
  const manual = results.filter((r) => r.state === "needs-person").length;
  const failed = results.filter((r) => r.state === "fail").length;
  const excepted = results.filter((r) => r.excepted).length;
  const pending = results.filter((r) => r.state === "pending").length;
  const missing = results.filter(
    (r) => r.state === "not-checked" || r.state === "Unverified",
  ).length;
  line.append(
    `${passed} of ${results.length} checks passed across ${plural(data.contract.scenarios.length, "scenario")}.`,
  );
  if (manual)
    line.append(
      el("span", { "data-state": "needs-person" }, [
        ` ${manual} ${manual === 1 ? "needs" : "need"} a person.`,
      ]),
    );
  if (failed) line.append(` ${failed} failed.`);
  if (excepted === 1) line.append(" A signed exception covers one failure.");
  else if (excepted) line.append(` Signed exceptions cover ${excepted} failures.`);
  if (pending) line.append(` ${pending} awaiting rollout.`);
  if (missing) line.append(` ${missing} unverified.`);
  return line;
}

/**
 * A comparison with labelled cells on narrow screens.
 * @param {string} label What the region is called. It must be unique on the page.
 * @param {string} caption
 * @param {string[]} headings
 * @param {(Node | string)[][]} rows
 */
function table(label, caption, headings, rows) {
  return el("div", { class: "seam-scroll", role: "region", tabindex: "0", "aria-label": label }, [
    el("table", { class: "seam-table seam-table-stack", role: "table" }, [
      el("caption", { class: "seam-label" }, [caption]),
      el("thead", { role: "rowgroup" }, [
        el(
          "tr",
          { role: "row" },
          headings.map((heading) => el("th", { scope: "col", role: "columnheader" }, [heading])),
        ),
      ]),
      el(
        "tbody",
        { role: "rowgroup" },
        rows.map((cells) =>
          el(
            "tr",
            { role: "row" },
            cells.map((cell, i) =>
              i === 0
                ? el("th", { scope: "row", role: "rowheader" }, [cell])
                : el("td", { role: "cell", "data-label": headings[i] ?? "" }, [cell]),
            ),
          ),
        ),
      ),
    ]),
  ]);
}

/** `<seam-lenses>`: the component named by `?component=<id>`, or the first contract. */
export class SeamLenses extends HTMLElement {
  /** @type {LensesData | undefined} */
  #data;
  /** @type {import("./api.js").Envelope<LensesData>["latestScan"]} */
  #scan = null;

  #navigation = new AbortController();

  disconnectedCallback() {
    this.#navigation.abort();
  }

  connectedCallback() {
    this.#navigation = new AbortController();
    this.replaceChildren(el("p", { class: "seam-muted" }, ["Loading the component…"]));
    void this.#load();
  }

  async #load() {
    try {
      const query = new URLSearchParams(location.search);
      let id = query.get("component");
      /** @type {import("./api.js").Envelope<Contract[]>} */
      const contracts = await getData("/api/contracts");
      id ??= contracts.data[0]?.id ?? null;
      if (id === null) {
        this.replaceChildren(
          el("p", { class: "seam-notice" }, ["No contract found under .seam/contracts."]),
        );
        this.setAttribute("ready", "");
        return;
      }
      if (!contracts.data.some((item) => item.id === id)) {
        this.replaceChildren(
          el("p", { class: "seam-notice" }, ["This component is unavailable."]),
          el("seam-button", { href: "/lenses.html" }, ["View available components"]),
        );
        this.setAttribute("ready", "");
        return;
      }
      /** @type {import("./api.js").Envelope<LensesData>} */
      const envelope = await getData(`/api/lenses/${encodeURIComponent(id)}`);
      this.#data = envelope.data;
      this.#scan = envelope.latestScan;
      this.#render(contracts.data.map((contract) => contract.id));
    } catch (error) {
      this.replaceChildren(
        el("p", { class: "seam-notice" }, [
          `The component could not be read: ${error instanceof Error ? error.message : error}`,
        ]),
      );
    }
  }

  /** @param {string[]} components */
  #render(components) {
    const data = this.#data;
    if (data === undefined) return;
    const { contract } = data;

    const results = new Map(
      contract.requirements.map((r) => [r, contract.scenarios.map((id) => result(data, r, id))]),
    );
    const header = el("header", { class: "seam-hero seam-component-header" }, [
      el("span", { class: "seam-label" }, [
        `Component · Agreement revision ${contract.revision} · ${plural(contract.requirements.length, "requirement")}`,
      ]),
      el("h1", {}, [contract.id]),
      summary(data, [...results.values()].flat()),
    ]);
    if (components.length > 1) {
      header.append(
        el(
          "nav",
          { class: "seam-filter", "aria-label": "Components" },
          components.map((id) => {
            const link = el("seam-button", { variant: "quiet", href: `?component=${id}` }, [id]);
            return link;
          }),
        ),
      );
    }
    if ((contract.outOfScope ?? []).length > 0) {
      header.append(
        el("p", { class: "seam-muted" }, [
          `Out of scope for this agreement: ${(contract.outOfScope ?? []).join(", ")}.`,
        ]),
      );
    }

    const inspector = el("aside", {
      class: "seam-card seam-scenario",
      "aria-label": "Selected scenario",
    });
    const canvas = el("section", { "data-label": "Canvas", class: "seam-stack-6" });
    const tabs = new SeamTabs();
    tabs.setAttribute("label", "Views");
    tabs.append(
      canvas,
      el("section", { "data-label": "Structure", class: "seam-structure" }, [
        el("div", { class: "seam-matrix" }, this.#structure(data, results)),
        inspector,
      ]),
      el("section", { "data-label": "Code", class: "seam-stack-6" }, this.#code(data)),
    );
    const warning = el("p", { class: "seam-notice", "aria-live": "polite" });
    const inspect = el("div");
    header.append(
      el("div", { class: "seam-inline" }, [
        el("code", { class: "seam-muted" }, [contract.source.code]),
        inspect,
      ]),
      warning,
    );
    const links = () => {
      inspect.replaceChildren(agreementLink(contract.id));
      for (const slot of this.querySelectorAll("[data-inspect]")) {
        slot.replaceChildren(agreementLink(contract.id, slot.getAttribute("data-inspect") ?? ""));
      }
    };

    const saved = el("section", { class: "seam-stack-2", "aria-labelledby": "saved" });
    this.replaceChildren(
      el("div", { class: "seam-stack-6" }, [header, tabs, this.#form(data, saved), saved]),
    );
    // Restore the controls in place so Back never discards an unsaved proposal.
    let restoring = false;
    let lens = "canvas";
    let scenario = data.scenarios[0]?.id;
    const remember = () => {
      if (restoring) return;
      warning.hidden = true;
      const url = new URL(location.href);
      url.searchParams.set("component", contract.id);
      url.searchParams.set("lens", lens);
      if (scenario) url.searchParams.set("scenario", scenario);
      if (url.href !== location.href) history.pushState(null, "", url);
      links();
    };
    const selectScenario = this.#canvas(data, canvas, inspector, (id) => {
      scenario = id;
      remember();
    });
    tabs.addEventListener("seam-select", (event) => {
      const index = /** @type {CustomEvent<{index:number}>} */ (event).detail.index;
      lens = LENSES[index] ?? "canvas";
      remember();
    });
    const restore = () => {
      const query = new URLSearchParams(location.search);
      const index = LENSES.indexOf(query.get("lens") ?? "canvas");
      const requested = query.get("scenario");
      const match = data.scenarios.find((item) => item.id === requested);
      warning.hidden = index >= 0 && (requested === null || !!match);
      warning.textContent = warning.hidden
        ? ""
        : "This link names an unavailable view or scenario. Showing the closest available selection.";
      restoring = true;
      tabs.select(Math.max(0, index));
      selectScenario(match ?? data.scenarios[0]);
      restoring = false;
      links();
    };
    restore();
    window.addEventListener("popstate", restore, { signal: this.#navigation.signal });
    void this.#saved(saved).then(() => this.setAttribute("ready", ""));
  }

  /**
   * @param {LensesData} data
   * @param {HTMLElement} panel
   * @param {HTMLElement} inspector
   * @param {(id:string)=>void} onSelect
   */
  #canvas(data, panel, inspector, onSelect) {
    const info = el("div", { class: "seam-stack-2" });
    const stage = el("div", { class: "seam-stage" });
    /** @param {LensesData["scenarios"][number]} scenario */
    const show = (scenario) => {
      const facts = el("dl", { class: "seam-facts" }, [
        fact("Route", scenario.route),
        fact("Fixture", scenario.fixture),
        fact("Viewport", scenario.viewport),
        fact("Theme", scenario.theme),
        fact("State", scenario.state),
        fact("Locator", scenario.locator),
      ]);
      info.replaceChildren(facts.cloneNode(true));
      if (!scenario.checked)
        info.append(el("p", { class: "seam-muted" }, [scenario.reason ?? "Not checked"]));
      if (scenario.url)
        info.append(el("a", { class: "seam-link", href: scenario.url }, ["Open live scenario"]));
      stage.replaceChildren(facts);
      if (!scenario.checked && data.target !== null) {
        stage.append(
          el("p", { class: "seam-notice" }, [
            `The latest scan did not check this scenario: ${scenario.reason ?? "no reason given"}.`,
          ]),
        );
      }
      if (scenario.url === null) {
        // Nothing scanned means no address is known. It is said, not left blank.
        stage.append(
          el("p", { class: "seam-notice" }, [
            "No scan yet, so there is no address to show this scenario from.",
          ]),
        );
        return;
      }
      // A scan of a build served on the scanning machine leaves no address a visitor can open.
      if (readOnly && /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(scenario.url)) {
        stage.append(
          el("p", { class: "seam-notice" }, [
            `The scan checked this scenario at ${data.target}, an address on the machine that ran it. This copy cannot show it. Structure and Code show what the scan recorded.`,
          ]),
        );
        return;
      }
      const [width = "1280", height = "800"] = scenario.viewport.split("x");
      stage.append(
        el("p", { class: "seam-muted" }, [
          `This is the page as ${data.target} serves it now. It is not a picture from the scan.${this.#scan === null ? "" : ` The latest scan checked build ${shortBuild(this.#scan.build)}.`}`,
        ]),
        el("div", {}, [el("seam-button", { href: scenario.url }, ["Open this scenario"])]),
        el(
          "div",
          {
            class: "seam-scroll seam-frame",
            role: "region",
            tabindex: "0",
            "aria-label": `${scenario.id}, rendered`,
          },
          [
            el("iframe", {
              title: `${scenario.id} at ${scenario.url}`,
              src: scenario.url,
              width,
              height,
              // The page may run its own scripts and read its own files, and nothing more.
              sandbox: "allow-scripts allow-same-origin",
              referrerpolicy: "no-referrer",
            }),
          ],
        ),
      );
    };

    if (!data.scenarios.length) {
      panel.append(el("p", { class: "seam-notice" }, ["This agreement names no scenario."]));
    }
    /** @type {LensesData["scenarios"][number] | undefined} */
    let current;
    /** @param {LensesData["scenarios"][number] | undefined} scenario */
    const select = (scenario) => {
      if (!scenario || current === scenario) return;
      current = scenario;
      for (const [i, s] of data.scenarios.entries()) {
        for (const buttons of [canvasButtons, structureButtons])
          buttons[i]?.setAttribute("pressed", String(s === scenario));
      }
      for (const cell of this.querySelectorAll("[data-scenario]")) {
        cell.toggleAttribute("data-selected", cell.getAttribute("data-scenario") === scenario.id);
      }
      show(scenario);
      onSelect(scenario.id);
    };
    const controls = () =>
      data.scenarios.map((scenario) => {
        const button = el("seam-button", { variant: "quiet" }, [scenario.id]);
        button.addEventListener("click", () => select(scenario));
        return button;
      });
    const canvasButtons = controls();
    const structureButtons = controls();
    inspector.append(
      el("h2", {}, ["Scenario"]),
      ...(data.scan
        ? [el("span", { class: "seam-label" }, [`Build ${shortBuild(data.scan.build)}`])]
        : []),
      el(
        "div",
        { class: "seam-filter", role: "group", "aria-label": "Scenario" },
        structureButtons,
      ),
      info,
    );
    inspector.hidden = !structureButtons.length;
    if (canvasButtons.length)
      panel.append(
        el("div", { class: "seam-filter", role: "group", "aria-label": "Scenario" }, [
          el("span", { class: "seam-label" }, ["Scenario"]),
          ...canvasButtons,
        ]),
        stage,
      );
    return select;
  }

  /** @param {LensesData} data @param {Map<Requirement,ReturnType<typeof result>[]>} results */
  #structure(data, results) {
    const { contract } = data;
    /** @type {Map<string, Requirement[]>} */
    const parts = new Map();
    for (const requirement of contract.requirements) {
      const part = "part" in requirement ? requirement.part : "";
      parts.set(part, [...(parts.get(part) ?? []), requirement]);
    }
    return [...parts].map(([part, requirements]) => {
      const selector = contract.source.parts?.[part];
      return el("section", { class: "seam-stack-6", "data-part": part }, [
        el("div", { class: "seam-part" }, [
          el("h2", {}, [part === "" ? "Whole component" : part]),
          ...(selector === undefined ? [] : [el("span", { class: "seam-mono" }, [selector])]),
        ]),
        ...requirements.map((requirement) =>
          this.#requirement(data, requirement, results.get(requirement) ?? []),
        ),
      ]);
    });
  }

  /**
   * @param {LensesData} data
   * @param {Requirement} requirement
   * @param {ReturnType<typeof result>[]} results
   */
  #requirement(data, requirement, results) {
    const { contract } = data;
    const article = el(
      "article",
      { class: "seam-requirement", "data-requirement": requirement.id },
      [
        el("div", { class: "seam-stack-1" }, [
          el("span", { class: "seam-label" }, [KINDS[requirement.kind]]),
          el("h3", { class: "seam-requirement-id" }, [requirement.id]),
          el("p", {}, [statement(requirement)]),
          el("div", { "data-inspect": requirement.id }),
        ]),
      ],
    );
    if ("token" in requirement) {
      const value = data.tokens[requirement.token];
      article.append(
        el("p", { class: "seam-mono" }, [
          value === undefined
            ? `${requirement.token} is not in ${contract.source.tokens}`
            : `${requirement.token} = ${value}`,
        ]),
      );
    }

    const rows = results.map((r) => [
      r.id,
      r.expected,
      r.observed,
      el("seam-status", { state: r.excepted ? "excepted" : r.state }),
      r.note,
    ]);
    const cells = el(
      "div",
      { class: "seam-scenario-results" },
      results.map((r) =>
        el("div", { "data-scenario": r.id }, [
          el("span", { class: "seam-mono" }, [r.id]),
          el("strong", {}, [r.observed]),
          el("seam-status", { state: r.excepted ? "excepted" : r.state }),
          ...(r.note ? [el("span", { class: "seam-muted" }, [r.note])] : []),
        ]),
      ),
    );
    const details = el("details", {}, [el("summary", {}, ["Measurements and history"])]);
    article.append(cells, details);
    details.append(
      table(
        `Latest observation of ${requirement.id}`,
        this.#scan === null
          ? "Latest observation: no scan yet"
          : `Latest observation, build ${shortBuild(this.#scan.build)}`,
        ["Scenario", "Expected", "Observed", "Result", "Note"],
        rows,
      ),
    );

    const history = data.history[requirement.id] ?? [];
    details.append(
      el("div", { class: "seam-stack-2" }, [
        el("span", { class: "seam-label" }, ["History"]),
        history.length === 0
          ? el("p", { class: "seam-muted" }, ["No history found in git for this requirement."])
          : el(
              "ol",
              { class: "seam-history" },
              history.map((change) => {
                const what =
                  change.change === "changed"
                    ? `Changed ${(change.fields ?? []).join(", ")}`
                    : change.change === "added"
                      ? "Added"
                      : "Removed";
                return el("li", {}, [
                  el("span", {}, [
                    `${what}${change.revision === undefined ? "" : ` in revision ${change.revision}`}: ${change.subject}`,
                  ]),
                  el("span", { class: "seam-row-detail" }, [
                    `${change.author}, ${dateTimeLabel(new Date(change.time))}, commit ${shortBuild(change.commit)}`,
                  ]),
                ]);
              }),
            ),
      ]),
    );
    return article;
  }

  /** @param {LensesData} data */
  #code(data) {
    return [
      el("h2", { class: "seam-section" }, ["Where the agreement touches code"]),
      el("p", { class: "seam-muted" }, [
        "A line is marked only where a check recorded it as evidence. Checks that measure the rendered page record no line.",
      ]),
      ...data.sources.map((source) => {
        const section = el("section", { class: "seam-card", "data-source": source.path }, [
          el("h2", { class: "seam-mono" }, [source.path]),
        ]);
        if (source.symbol !== undefined) {
          section.append(
            el("p", { class: "seam-muted" }, [
              `The agreement names ${source.symbol} in this file.`,
            ]),
          );
        }
        section.append(
          el("p", { class: "seam-muted" }, [
            source.marks.length === 0
              ? "No check recorded a line in this file."
              : `${plural(source.marks.length, "line")} marked: ${source.marks.map((mark) => `line ${mark.line} for ${mark.requirement}`).join(", ")}.`,
          ]),
        );
        if (source.lines === null) {
          section.append(
            el("p", { class: "seam-notice" }, ["This file could not be read from the repo."]),
          );
          return section;
        }
        section.append(
          el(
            "div",
            { class: "seam-scroll", role: "region", tabindex: "0", "aria-label": source.path },
            [
              el(
                "ol",
                { class: "seam-code" },
                source.lines.map((text, i) => {
                  const marks = source.marks.filter((mark) => mark.line === i + 1);
                  const line = el("li", {}, [el("code", {}, [text === "" ? " " : text])]);
                  if (marks.length > 0) {
                    line.className = "seam-code-marked";
                    line.append(
                      el("span", { class: "seam-code-mark" }, [
                        marks.map((mark) => mark.requirement).join(", "),
                      ]),
                    );
                  }
                  return line;
                }),
              ),
            ],
          ),
        );
        return section;
      }),
    ];
  }

  /**
   * The "Propose a change" form. It writes a JSON Patch against the contract.
   * @param {LensesData} data
   * @param {HTMLElement} saved
   */
  #form(data, saved) {
    const { contract } = data;
    const selectId = uid("requirement");
    const whyId = uid("why");
    const select = /** @type {HTMLSelectElement} */ (
      el(
        "select",
        { id: selectId, class: "seam-input" },
        contract.requirements.map((r) => el("option", { value: r.id }, [r.id])),
      )
    );
    const fields = el("div", { class: "seam-fields" });
    const why = el("textarea", { id: whyId, class: "seam-input", rows: "3" });
    const output = el("pre", { class: "seam-patch", tabindex: "0", "aria-label": "The patch" });
    const status = el("p", { role: "status" });
    const errors = el("ul", { class: "seam-errors" });
    /** @type {Map<string, HTMLInputElement>} */
    let inputs = new Map();

    /** @returns {PatchOperation[]} */
    const patch = () => {
      const index = contract.requirements.findIndex((r) => r.id === select.value);
      const requirement = contract.requirements[index];
      if (requirement === undefined) return [];
      /** @type {Record<string, unknown>} */
      const current = { ...requirement };
      /** @type {PatchOperation[]} */
      const changes = [];
      for (const [field, input] of inputs) {
        const before = current[field];
        const value =
          typeof before === "number"
            ? input.value.trim() === ""
              ? null
              : Number(input.value)
            : Array.isArray(before)
              ? input.value
                  .split(",")
                  .map((item) => item.trim())
                  .filter((item) => item !== "")
              : input.value;
        if (JSON.stringify(value) !== JSON.stringify(before)) {
          changes.push({ op: "replace", path: `/requirements/${index}/${field}`, value });
        }
      }
      if (changes.length === 0) return [];
      return [
        // The guard: the patch applies only if this is still the requirement it was written for.
        { op: "test", path: `/requirements/${index}/id`, value: requirement.id },
        ...changes,
        { op: "replace", path: "/revision", value: contract.revision + 1 },
      ];
    };

    const preview = () => {
      const operations = patch();
      output.textContent =
        operations.length === 0
          ? "Change a value to see the patch."
          : JSON.stringify(operations, null, 2);
    };

    const build = () => {
      const requirement = contract.requirements.find((r) => r.id === select.value);
      inputs = new Map();
      fields.replaceChildren();
      for (const [field, value] of Object.entries(requirement ?? {})) {
        if (field === "id" || field === "kind") continue;
        const id = uid("field");
        const input = /** @type {HTMLInputElement} */ (
          el("input", {
            id,
            class: "seam-input",
            type: typeof value === "number" ? "number" : "text",
            value: Array.isArray(value) ? value.join(", ") : String(value),
          })
        );
        input.addEventListener("input", preview);
        inputs.set(field, input);
        fields.append(
          el("div", { class: "seam-field" }, [
            el("label", { for: id }, [
              Object.hasOwn(FIELDS, field)
                ? FIELDS[/** @type {keyof typeof FIELDS} */ (field)]
                : field,
            ]),
            input,
          ]),
        );
      }
      if (inputs.size === 0) {
        fields.append(
          el("p", { class: "seam-muted" }, ["This requirement has no values to change."]),
        );
      }
      preview();
    };
    select.addEventListener("change", build);
    build();

    const save = el("seam-button", { variant: "primary" }, ["Save proposal"]);
    save.addEventListener("click", async () => {
      status.textContent = "";
      errors.replaceChildren();
      const operations = patch();
      const reason = /** @type {HTMLTextAreaElement} */ (why).value.trim();
      const problems = [
        ...(operations.length === 0 ? ["Change a value first."] : []),
        ...(reason === "" ? ["Say why the change is needed."] : []),
      ];
      if (problems.length > 0) {
        errors.replaceChildren(...problems.map((problem) => el("li", {}, [problem])));
        return;
      }
      try {
        /** @type {Awaited<ReturnType<typeof postData<SavedProposal>>>} */
        const result = await postData("/api/proposals", {
          contract: contract.id,
          baseRevision: contract.revision,
          reason,
          patch: operations,
        });
        if (!result.ok) {
          const refused = result.body.error?.errors ?? [
            { code: "", pointer: "", message: result.body.error?.message ?? "refused" },
          ];
          errors.replaceChildren(
            ...refused.map((e) =>
              el("li", {}, [`${e.message}${e.code === "" ? "" : ` (${e.code})`}`]),
            ),
          );
          return;
        }
        status.textContent = `Saved as seam-proposals/${result.body.data.id}.json. The patched agreement is valid at revision ${contract.revision + 1}. Nothing signed has changed.`;
        await this.#saved(saved);
      } catch (error) {
        errors.replaceChildren(
          el("li", {}, [
            `The proposal could not be sent: ${error instanceof Error ? error.message : error}`,
          ]),
        );
      }
    });

    return el("section", { class: "seam-card seam-draft", "aria-labelledby": "propose" }, [
      el("div", { class: "seam-stack-2" }, [
        el("h2", { id: "propose", class: "seam-section" }, ["Propose a change"]),
        el("p", { class: "seam-muted" }, [
          readOnly
            ? `The form shows the JSON Patch a change to revision ${contract.revision} would write. ${READ_ONLY}`
            : `This writes a JSON Patch against revision ${contract.revision} and saves it on this machine. It does not open a pull request, and nothing signed changes.`,
        ]),
      ]),
      el("div", { class: "seam-draft-fields" }, [
        el("div", { class: "seam-field" }, [
          el("label", { for: selectId }, ["Requirement"]),
          select,
        ]),
        fields,
      ]),
      el("div", { class: "seam-field" }, [el("label", { for: whyId }, ["Why"]), why]),
      el("div", { class: "seam-stack-2" }, [
        el("span", { class: "seam-label" }, ["Patch"]),
        output,
      ]),
      el("div", {}, [save]),
      status,
      el("div", { role: "alert" }, [errors]),
    ]);
  }

  /** @param {HTMLElement} section */
  async #saved(section) {
    /** @type {SavedProposal[]} */
    let proposals = [];
    try {
      /** @type {import("./api.js").Envelope<SavedProposal[]>} */
      const envelope = await getData("/api/proposals");
      proposals = envelope.data.filter((p) => p.contract === this.#data?.contract.id);
    } catch {
      // The list is a convenience. The form above still reports each save.
    }
    section.replaceChildren(
      el("h2", { id: "saved", class: "seam-label" }, ["Saved on this machine"]),
      ...(proposals.length === 0
        ? []
        : [
            el("div", {}, [
              el("seam-button", { href: "/contract.html" }, ["Review and publish in Reviews"]),
            ]),
          ]),
      proposals.length === 0
        ? el("p", { class: "seam-muted" }, ["No proposal saved yet."])
        : el(
            "ul",
            { class: "seam-list" },
            proposals.map((proposal) =>
              el("li", {}, [
                el("seam-row", {
                  heading: proposal.reason,
                  detail: `${proposal.id}.json · against revision ${proposal.baseRevision} · ${proposal.patch
                    .filter((operation) => operation.op !== "test")
                    .map((operation) => `${operation.path} = ${JSON.stringify(operation.value)}`)
                    .join(", ")}`,
                }),
              ]),
            ),
          ),
    );
  }
}

customElements.define("seam-lenses", SeamLenses);
