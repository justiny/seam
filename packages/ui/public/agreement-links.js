import { el } from "./elements.js";
/** @typedef {import("../../core/src/contract.ts").Requirement} Requirement */

/**
 * What a requirement asks, in a sentence.
 * @param {Requirement} r
 */
export function statement(r) {
  switch (r.kind) {
    case "token-binding":
      return `The ${r.part}'s ${r.property} is bound to ${r.token} in the stylesheet.`;
    case "style-equals-token":
      return `The ${r.part}'s ${r.property} renders as the value of ${r.token}.`;
    case "min-size":
      return `The ${r.part} is at least ${r.width} by ${r.height} px.`;
    case "max-count":
      return r.selector === "li"
        ? `The ${r.part} section can contain at most ${r.max} list ${r.max === 1 ? "item" : "items"}.`
        : `The ${r.part} section can contain at most ${r.max} elements matching "${r.selector}".`;
    case "largest-text":
      return `The ${r.part} has larger text than the ${r.than.join(", ")}.`;
    case "accessible-name":
      return `The ${r.part}'s accessible name matches ${r.pattern}.`;
    case "manual":
      return r.statement;
    default:
      return "axe finds no violations in the component.";
  }
}

/** @param {string} component @param {string} [requirement] @param {string} [scenario] */
export function agreementLink(component, requirement, scenario) {
  const query = new URLSearchParams({ component });
  if (requirement) query.set("requirement", requirement);
  if (scenario) query.set("scenario", scenario);
  query.set("from", location.pathname + location.search);
  return el("seam-button", { href: `/agreement.html?${query}` }, [
    requirement ? `Current agreement for ${requirement}` : `Current agreement for ${component}`,
  ]);
}

/** @param {string | null} from */
export function returnLink(from) {
  const pages = new Map([
    ["/drift.html", "Findings"],
    ["/contract.html", "Reviews"],
    ["/lenses.html", "Components"],
    ["/ledger.html", "History"],
    ["/agreement.html", "agreement"],
  ]);
  if (!from || !URL.canParse(from, location.origin)) return [];
  const url = new URL(from, location.origin);
  const name = pages.get(url.pathname);
  if (!name || url.origin !== location.origin) return [];
  return [el("seam-button", { href: url.pathname + url.search }, [`Back to ${name}`])];
}

/** @param {string} run */
export function scanLink(run) {
  return el("seam-button", { href: `/api/bundles/${encodeURIComponent(run)}` }, [
    "Scan record (JSON)",
  ]);
}
