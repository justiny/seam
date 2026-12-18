// Shared presentation only. The server owns every finding's identity and state.
/** @typedef {import("../../core/src/findings.ts").Finding} Finding */
/** @typedef {import("../../core/src/contract.ts").Contract} Contract */
/** @typedef {import("../../core/src/bundle.ts").Observation} Observation */

/**
 * Which owner group a kind of check usually speaks to (ADR 0065), for a requirement that
 * does not name one itself (ADR 0066). It colours a row and nothing else: who must sign is
 * decided by the owners file, never by this.
 * @type {Record<string, "appearance" | "behavior" | "accessibility">}
 */
const CONCERNS = {
  "token-binding": "appearance",
  "style-equals-token": "appearance",
  "largest-text": "appearance",
  "max-count": "appearance",
  "min-size": "accessibility",
  "accessible-name": "accessibility",
  axe: "accessibility",
  manual: "behavior",
};

/** @param {string} name */
const words = (name) => name.replace(/[-_]+/g, " ");

/** @param {string} text */
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** @param {Pick<Observation,"contract"|"requirement"|"check">} item @param {Contract[]} contracts */
function requirement(item, contracts) {
  return contracts
    .find((c) => c.id === item.contract)
    ?.requirements.find((r) => r.id === item.requirement && r.kind === item.check);
}

/**
 * The owner group a check speaks to: the one its requirement names, or else the usual one
 * for its kind. Nothing for a kind this list does not know.
 * @param {Pick<Observation,"contract"|"requirement"|"check">} item @param {Contract[]} contracts
 * @returns {{concern: string} | Record<string, never>}
 */
export function concern(item, contracts) {
  const named = requirement(item, contracts)?.concern;
  if (named) return { concern: named };
  return Object.hasOwn(CONCERNS, item.check) ? { concern: CONCERNS[item.check] ?? "" } : {};
}

/** @param {Finding} item @param {Contract[]} contracts */
export function title(item, contracts) {
  const r = requirement(item, contracts);
  if (!r) return sentence(words(item.requirement));
  const part = "part" in r && r.part !== "root" ? words(r.part) : words(item.contract);
  const historical = item.state === "verified" || item.state === "dismissed";
  switch (r.kind) {
    case "token-binding":
      return sentence(
        historical
          ? `${part} ${r.property} token`
          : `${part} ${r.property} ${/^literal [^(]+$/.test(item.failed.observed) ? "uses a hardcoded value" : "does not use the agreed token"}`,
      );
    case "style-equals-token":
      return sentence(
        historical ? `${part} ${r.property} on screen` : `${part} ${r.property} differs on screen`,
      );
    case "min-size":
      return sentence(`${part} target size`);
    case "max-count":
      return sentence(`Maximum number of ${part}`);
    case "largest-text":
      return sentence(`${part} text size`);
    case "accessible-name":
      return sentence(`${part} accessible name`);
    case "manual":
      return r.statement;
    case "axe":
      return "Automated accessibility check";
  }
}

/** @param {Observation | Finding} item @param {Contract[]} contracts */
export function property(item, contracts) {
  const r = requirement(item, contracts);
  return r && "property" in r ? { part: r.part, property: r.property } : null;
}

/** @param {Observation | Finding} a @param {Observation | Finding} b @param {Contract[]} contracts */
export function sameProperty(a, b, contracts) {
  const left = property(a, contracts);
  const right = property(b, contracts);
  return (
    left !== null &&
    right !== null &&
    a.contract === b.contract &&
    a.scenario === b.scenario &&
    left.part === right.part &&
    left.property === right.property
  );
}

/** Keep one link per finding. Only combine evidence from the same failing scan.
 * @param {Finding[]} findings @param {Contract[]} contracts */
export function groups(findings, contracts) {
  /** @type {Map<string, Finding[]>} */
  const byTarget = new Map();
  for (const item of findings) {
    const target = property(item, contracts);
    const key = target
      ? JSON.stringify([
          item.contract,
          item.scenario,
          item.failed.run,
          item.failed.contractRevision,
          target,
        ])
      : item.key;
    const group = byTarget.get(key) ?? [];
    group.push(item);
    byTarget.set(key, group);
  }
  return [...byTarget.values()];
}

/** Sets whose checks failed the same way in more than one component. Scripts can say the
 * measurement matches. Nothing here says the cause does.
 * @param {Finding[][]} sets */
export function measurements(sets) {
  /** @type {Map<string, Finding[][]>} */
  const shared = new Map();
  for (const items of sets) {
    const key = JSON.stringify(
      items
        .map((item) => [item.check, item.requirement, item.failed.expected, item.failed.observed])
        .sort(),
    );
    shared.set(key, [...(shared.get(key) ?? []), items]);
  }
  return [...shared.values()].filter(
    (group) => new Set(group.flat().map((item) => item.contract)).size > 1,
  );
}
