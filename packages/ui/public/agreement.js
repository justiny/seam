import { returnLink, scanLink, statement } from "./agreement-links.js";
import { dateTimeLabel, getData, runTime, shortBuild } from "./api.js";
import { el, retryRead } from "./elements.js";

/** @typedef {import("../../server/src/index.ts").LensesData} LensesData */
/** @typedef {LensesData["contract"]["requirements"][number]} Requirement */

/** @param {string} text */
const note = (text) => el("p", { class: "seam-muted" }, [text]);

/** @param {LensesData} data @param {Requirement} requirement @param {string} scenario */
function result({ contract, scan, scenarios, observations, history }, requirement, scenario) {
  const row = el("div", { class: "seam-stack-1" }, [el("h3", {}, [scenario])]);
  const coverage = scenarios.find((item) => item.id === scenario);
  const matches = observations.filter(
    (item) =>
      item.requirement === requirement.id &&
      item.check === requirement.kind &&
      item.scenario === scenario,
  );
  const observation = matches.length === 1 ? matches[0] : undefined;
  const change = history[requirement.id]?.[0];
  const measured = scan && runTime(scan.run);
  if (!scan || scan.revision !== contract.revision) {
    row.append(note("Unverified · No matching signed revision in the latest scan."));
  } else if (change && (!measured || measured.getTime() <= Date.parse(change.time))) {
    row.append(note("Unverified · This scan does not follow the recorded change."));
  } else if (!coverage?.checked || !observation) {
    row.append(note(`Unverified · ${coverage?.reason ?? "No unique observation for this check"}.`));
  } else {
    const status =
      observation.outcome === "fail"
        ? "Failed"
        : observation.outcome === "needs-person" || requirement.kind === "manual"
          ? "Needs a person"
          : scan.pending
            ? "Unverified · Rollout pending"
            : "Passed";
    row.append(
      el("p", {}, [
        el("strong", {}, [status]),
        ` · Expected ${observation.expected} · Observed ${observation.observed}`,
      ]),
    );
    const source = observation.evidence;
    if (source?.endsWith(".png")) {
      const image = el("img", {
        class: "seam-evidence",
        src: `/evidence/${encodeURIComponent(scan.run)}/${encodeURIComponent(source)}`,
        alt: `Scan capture of ${contract.id} in ${scenario}`,
      });
      image.addEventListener("error", () =>
        image.replaceWith(
          note(`Capture unavailable on this machine. Run seam pull to fetch ${source}.`),
        ),
      );
      row.append(image);
    } else if (source) row.append(note(source));
    else if (observation.outcome === "fail")
      row.append(note("No capture recorded for this check."));
  }
  for (const exception of contract.exceptions ?? []) {
    if (
      exception.requirement === requirement.id &&
      (!exception.scenario || exception.scenario === scenario)
    )
      row.append(note(`Signed exception · ${exception.reason}`));
  }
  return row;
}

/** @param {LensesData} data @param {URLSearchParams} query */
function agreement(data, query) {
  const { contract, scan } = data;
  const selected = query.get("requirement") ?? contract.requirements[0]?.id;
  const requirement = contract.requirements.find((r) => r.id === selected);
  const component = contract.id;
  const scope = el("section", {}, [
    el("h2", {}, ["Scope and responsibility"]),
    el("p", {}, [`Covers ${contract.scenarios.join(", ")}.`]),
    ...Object.entries(contract.owners).map(([area, people]) =>
      el("p", {}, [el("strong", {}, [area]), ` · ${people.join(", ")}`]),
    ),
    ...data.rules.map((rule) =>
      el("p", {}, [
        `${rule.name} · ${rule.signedBy.join(", ")} authorized ${rule.agent} to merge literal-to-token changes when rendering stays unchanged.`,
      ]),
    ),
  ]);
  if (contract.outOfScope?.length)
    scope.append(note(`Out of scope · ${contract.outOfScope.join(", ")}`));
  if (data.unreadableRules) scope.append(note("Some rules could not be read."));
  else if (!data.rules.length) scope.append(note("No delegated merge rule for this component."));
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
    el("div", { class: "seam-stack-2" }, [
      el("span", { class: "seam-label" }, [
        `Current signed agreement · Revision ${contract.revision}`,
      ]),
      el("h1", {}, [component]),
      note(`.seam/contracts/${component}.json`),
    ]),
    el("div", { class: "seam-field" }, [
      el("label", { for: "requirement" }, ["Requirement"]),
      picker,
    ]),
  ]);
  if (!requirement) {
    page.append(note("This requirement is unavailable in the current agreement."), scope);
    return page;
  }
  const scenario = query.get("scenario");
  const scenarios = [...contract.scenarios].sort(
    (a, b) => Number(b === scenario) - Number(a === scenario),
  );
  const time = scan && runTime(scan.run);
  const evidence = el("section", {}, [
    el("h2", {}, ["Latest scan"]),
    note(
      scan
        ? `${time ? dateTimeLabel(time) : scan.run} · Build ${shortBuild(scan.build)} · ${scan.revision === null ? "No matching contract" : `Revision ${scan.revision}`}${scan.pending ? " · Rollout pending" : ""}`
        : "No scan available. Run seam pull to look for a recorded scan. A merge alone leaves verification outstanding.",
    ),
  ]);
  if (scenario && !scenarios.includes(scenario))
    evidence.append(note(`${scenario} is outside the current scope.`));
  evidence.append(...scenarios.map((id) => result(data, requirement, id)));
  const preview = new URLSearchParams({ component, lens: "canvas" });
  if (scenario && scenarios.includes(scenario)) preview.set("scenario", scenario);
  if (scan)
    evidence.append(
      el("div", { class: "seam-inline" }, [
        scanLink(scan.run),
        el("seam-button", { href: `/lenses.html?${preview}` }, ["Open live preview"]),
      ]),
    );
  const changes = el("section", {}, [el("h2", {}, ["Requirement changes"])]);
  const history = data.history[requirement.id] ?? [];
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
      el("div", { class: "seam-stack-2" }, [
        el("p", {}, [
          `${change.change === "added" ? "Added" : change.change === "removed" ? "Removed" : "Changed"}${change.fields?.length ? ` ${change.fields.join(", ")}` : ""} · Revision ${change.revision ?? "unknown"} · ${change.subject}`,
        ]),
        note(`Author ${change.author} · ${dateTimeLabel(new Date(change.time))}`),
        el("seam-button", { href: `/ledger.html?${params}` }, [
          `Decision history for ${shortBuild(change.commit)}`,
        ]),
      ]),
    );
  }
  page.append(el("p", {}, [statement(requirement)]), evidence, changes, scope);
  return page;
}

class SeamAgreement extends HTMLElement {
  async connectedCallback() {
    const query = new URLSearchParams(location.search);
    this.replaceChildren(...returnLink(query.get("from")));
    try {
      /** @type {import("./api.js").Envelope<LensesData>} */
      const { data } = await getData(
        `/api/lenses/${encodeURIComponent(query.get("component") ?? "")}`,
      );
      this.append(agreement(data, query));
    } catch (error) {
      this.append(
        el("h1", {}, ["Agreement unavailable"]),
        note(String(error)),
        retryRead(),
        el("seam-button", { href: "/lenses.html" }, ["Available components"]),
      );
    }
    this.setAttribute("ready", "");
  }
}
customElements.define("seam-agreement", SeamAgreement);
