import { returnLink, scanLink, statement } from "./agreement-links.js";
import { dateTimeLabel, fileUrl, getData, plural, runTime, shortBuild } from "./api.js";
import { el, retryRead } from "./elements.js";

/** @typedef {import("../../server/src/index.ts").LensesData} LensesData */
/** @typedef {LensesData["contract"]["requirements"][number]} Requirement */

/** @param {string} text */
const note = (text) => el("p", { class: "seam-muted" }, [text]);

/** @param {string} label @param {string} value */
function measurement(label, value) {
  return el("div", { class: "seam-stat" }, [el("dt", {}, [label]), el("dd", {}, [value])]);
}

/** @param {LensesData} data @param {Requirement} requirement @param {string} scenario */
function result({ contract, scan, scenarios, observations, history }, requirement, scenario) {
  const heading = el("div", { class: "agreement-line" }, [el("h3", {}, [scenario])]);
  const row = el("article", { class: "seam-card agreement-result", "data-scenario": scenario }, [
    heading,
  ]);
  const coverage = scenarios.find((item) => item.id === scenario);
  const matches = observations.filter(
    (item) =>
      item.contract === contract.id &&
      item.requirement === requirement.id &&
      item.check === requirement.kind &&
      item.scenario === scenario,
  );
  const observation = matches.length === 1 ? matches[0] : undefined;
  const change = history[requirement.id]?.[0];
  const measured = scan && runTime(scan.run);
  let reason = "";
  if (!scan || scan.revision !== contract.revision) {
    reason = "No matching signed revision in the latest scan.";
  } else if (change && (!measured || measured.getTime() <= Date.parse(change.time))) {
    reason = "This scan does not follow the recorded change.";
  } else if (!coverage?.checked || !observation) {
    reason = `${coverage?.reason ?? "No unique observation for this check"}.`;
  }
  if (reason || !scan || !observation) {
    row.append(note(`Unverified · ${reason}`));
  } else {
    // The shared state keys. A failure a signed exception covers reads as it does on Findings.
    const excepted = contract.exceptions?.some(
      (e) => e.requirement === requirement.id && (!e.scenario || e.scenario === scenario),
    );
    const status =
      observation.outcome === "fail"
        ? excepted
          ? "excepted"
          : "fail"
        : observation.outcome === "needs-person" || requirement.kind === "manual"
          ? "needs-person"
          : scan.pending
            ? "pending"
            : "pass";
    heading.append(el("seam-status", { state: status }));
    if (status === "pending") row.append(note("Unverified · Rollout pending"));
    row.append(
      el("dl", { class: "agreement-values" }, [
        measurement("Expected", observation.expected),
        measurement("Observed", observation.observed),
      ]),
    );
    const source = observation.evidence;
    if (source?.endsWith(".png")) {
      const image = el("img", {
        class: "seam-evidence",
        src: fileUrl(`/evidence/${encodeURIComponent(scan.run)}/${encodeURIComponent(source)}`),
        alt: `Scan capture of ${contract.id} in ${scenario}`,
      });
      image.addEventListener("error", () =>
        image.replaceWith(
          note(`Capture unavailable on this machine. Run seam pull to fetch ${source}.`),
        ),
      );
      row.append(image);
    } else if (source) row.append(el("code", { class: "seam-muted" }, [source]));
    else if (observation.outcome === "fail")
      row.append(note("No capture recorded for this check."));
  }
  for (const exception of contract.exceptions ?? []) {
    if (
      exception.requirement === requirement.id &&
      (!exception.scenario || exception.scenario === scenario)
    )
      row.append(
        el("div", { class: "agreement-exception" }, [
          el("strong", {}, ["Signed exception"]),
          el("p", {}, [exception.reason]),
        ]),
      );
  }
  return row;
}

/** @param {LensesData} data @param {URLSearchParams} query */
function agreement(data, query) {
  const { contract, scan } = data;
  const selected = query.get("requirement") ?? contract.requirements[0]?.id;
  const requirement = contract.requirements.find((r) => r.id === selected);
  const component = contract.id;
  const scope = el("section", { class: "seam-card agreement-context" }, [
    el("h2", {}, ["Scope and responsibility"]),
    el("div", { class: "seam-tags" }, [
      "Covers",
      ...contract.scenarios.map((id) => el("span", {}, [id])),
    ]),
    el(
      "dl",
      { class: "agreement-owners" },
      Object.entries(contract.owners).map(([area, people]) =>
        el("div", { class: "agreement-line" }, [
          el("dt", { class: "seam-concern", "data-concern": area }, [area]),
          el("dd", { class: "seam-mono" }, [people.join(", ") || "No owner named"]),
        ]),
      ),
    ),
    ...data.rules.map((rule) =>
      el("div", { class: "agreement-rule" }, [
        el("strong", { class: "seam-mono" }, [`Rule · ${rule.name}`]),
        el("p", {}, [
          `${rule.signedBy.join(", ")} authorized ${rule.agent} to merge literal-to-token changes when rendering stays unchanged.`,
        ]),
      ]),
    ),
  ]);
  if (contract.outOfScope?.length)
    scope.append(
      el("div", { class: "seam-tags" }, [
        "Out of scope",
        ...contract.outOfScope.map((id) => el("span", {}, [id])),
      ]),
    );
  if (data.unreadableRules) scope.append(note("Some rules could not be read."));
  else if (!data.rules.length) scope.append(note("No delegated merge rule for this component."));
  const choices = el(
    "nav",
    { class: "agreement-options", "aria-label": "Requirements" },
    contract.requirements.map((r) => {
      const params = new URLSearchParams(query);
      params.set("requirement", r.id);
      const link = el("a", { href: `?${params}` }, [r.id]);
      if (r === requirement) link.setAttribute("aria-current", "page");
      return link;
    }),
  );
  const picker = el(
    "select",
    { id: "requirement", class: "seam-input" },
    contract.requirements.map((r) => el("option", { value: r.id }, [r.id])),
  );
  if (picker instanceof HTMLSelectElement) {
    picker.value = selected ?? "";
    picker.addEventListener("change", () => {
      query.set("requirement", picker.value);
      location.assign(`?${query}`);
    });
  }
  const page = el("div", { class: "seam-stack-6 seam-inspection-body" }, [
    el("header", { class: "seam-hero" }, [
      el("span", { class: "seam-label" }, [
        `Current signed agreement · Revision ${contract.revision}`,
      ]),
      el("h1", {}, [component]),
      el("code", { class: "seam-muted" }, [`.seam/contracts/${component}.json`]),
    ]),
    el("div", { class: "seam-field agreement-picker" }, [
      el("label", { for: "requirement" }, ["Requirement"]),
      picker,
      choices,
    ]),
  ]);
  if (!requirement) {
    page.append(
      note("This requirement is unavailable in the current agreement."),
      el("seam-button", { href: `/lenses.html?component=${encodeURIComponent(component)}` }, [
        "Component overview",
      ]),
      scope,
    );
    return page;
  }
  const scenario = query.get("scenario");
  const scenarios = [...contract.scenarios].sort(
    (a, b) => Number(b === scenario) - Number(a === scenario),
  );
  const time = scan && runTime(scan.run);
  const meta = el("div", { class: "agreement-line" }, [
    el("span", { class: "seam-label" }, [requirement.kind]),
  ]);
  if ("token" in requirement) {
    const value = data.tokens[requirement.token];
    meta.append(
      el("code", { class: "seam-muted" }, [
        value === undefined
          ? `${requirement.token} · unresolved`
          : `${requirement.token} = ${value}`,
      ]),
    );
  }
  const evidence = el("section", { class: "seam-card agreement-terms" }, [
    meta,
    el("h2", { class: "seam-title" }, [statement(requirement)]),
    el("div", { class: "agreement-line" }, [
      el("h3", {}, ["Latest scan"]),
      note(
        scan
          ? `${time ? dateTimeLabel(time) : scan.run} · Build ${shortBuild(scan.build)} · ${scan.revision === null ? "No matching agreement revision" : `Revision ${scan.revision}`}${scan.pending ? " · Rollout pending" : ""}`
          : "No scan available. Run seam pull to look for a recorded scan. A merge alone leaves verification outstanding.",
      ),
    ]),
  ]);
  if (scenario && !scenarios.includes(scenario))
    evidence.append(note(`${scenario} is outside the current scope.`));
  evidence.append(
    el(
      "div",
      { class: "agreement-results" },
      scenarios.map((id) => result(data, requirement, id)),
    ),
  );
  const preview = new URLSearchParams({ component, lens: "canvas" });
  if (scenario && scenarios.includes(scenario)) preview.set("scenario", scenario);
  if (scan)
    evidence.append(
      el("div", { class: "seam-inline" }, [
        scanLink(scan.run),
        el("seam-button", { href: `/lenses.html?${preview}` }, ["Open live preview"]),
      ]),
    );
  const history = data.history[requirement.id] ?? [];
  const changes = el("section", { class: "seam-card agreement-context" }, [
    el("div", { class: "agreement-line" }, [
      el("h2", {}, ["Requirement changes"]),
      el("span", { class: "seam-mono" }, [plural(history.length, "change")]),
    ]),
  ]);
  if (!history.length)
    changes.append(
      note("No commit recorded for this requirement. Authorization is unknown."),
      el("seam-button", { href: `/ledger.html?scope=${encodeURIComponent(component)}` }, [
        "Component history",
      ]),
    );
  for (const change of history) {
    const params = new URLSearchParams({
      commit: change.commit,
      from: location.pathname + location.search,
    });
    changes.append(
      el("div", { class: "agreement-change" }, [
        el("span", { class: "seam-label" }, [
          `${change.change === "added" ? "Added" : change.change === "removed" ? "Removed" : "Changed"}${change.fields?.length ? ` ${change.fields.join(", ")}` : ""} · Revision ${change.revision ?? "unknown"}`,
        ]),
        el("p", {}, [change.subject]),
        note(`Author ${change.author} · ${dateTimeLabel(new Date(change.time))}`),
        el("a", { class: "seam-link", href: `/ledger.html?${params}` }, [
          `Decision history for ${shortBuild(change.commit)}`,
        ]),
      ]),
    );
  }
  page.append(evidence, el("div", { class: "agreement-contexts" }, [changes, scope]));
  return page;
}

class SeamAgreement extends HTMLElement {
  async connectedCallback() {
    const query = new URLSearchParams(location.search);
    this.replaceChildren(...returnLink(query.get("from")));
    const component = query.get("component");
    const components = el("seam-button", { href: "/lenses.html" }, ["Available components"]);
    if (!component) {
      // A link without a component names no agreement. Say so, and offer the way to one.
      this.append(
        el("header", { class: "seam-hero" }, [el("h1", {}, ["No component chosen"])]),
        note("An agreement belongs to one component. Choose a component to read what was signed."),
        components,
      );
      this.setAttribute("ready", "");
      return;
    }
    try {
      /** @type {import("./api.js").Envelope<LensesData>} */
      const { data } = await getData(`/api/lenses/${encodeURIComponent(component)}`);
      this.append(agreement(data, query));
    } catch (error) {
      this.append(
        el("header", { class: "seam-hero" }, [el("h1", {}, ["Agreement unavailable"])]),
        note(error instanceof Error ? error.message : String(error)),
        retryRead(),
        components,
      );
    }
    this.setAttribute("ready", "");
  }
}
customElements.define("seam-agreement", SeamAgreement);
