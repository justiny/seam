// A design sketch. It groups the fictional large-company day's findings in the page. The
// grouping is arithmetic on what a scan recorded. The readings of each cause are invented.

/**
 * @typedef {{ contract: string, requirement: string, scenario: string, state: string,
 *   since: string, expected: string, observed: string }} Finding
 * @typedef {{ viewer: string, owners: Record<string, Record<string, string[]>>,
 *   findings: Finding[] }} Day
 */

const day = /** @type {{ LARGE_DAY: Day }} */ (/** @type {unknown} */ (globalThis)).LARGE_DAY;
const TODAY = "20261217";
const area = (/** @type {Finding} */ f) => f.contract.split("-")[0] ?? "";
const people = (/** @type {string} */ name) => Object.values(day.owners[name] ?? {}).flat();
const mine = (/** @type {string} */ name) => people(name).includes(day.viewer);
const times = (/** @type {string} */ size) => size.replace("x", " × ");

/** How each requirement reads as a sentence, and a simulated agent's reading of its cause. */
const COPY =
  /** @type {Record<string, { title: (e: string, o: string) => string, concern: string, cause: string, rests: string, unknown: string, pick: string, path?: string }>} */ ({
    "padding-rendered": {
      title: (e, o) => `Padding renders ${o} where ${e} is agreed`,
      concern: "appearance",
      cause:
        "A shared stylesheet, src/shared/surface.css, has set padding to 20px since commit 4be21c9. Wei merged it yesterday at 4:42 PM. It overrides the spacing token on every surface in three product areas.",
      rests:
        "It is the only change to shared styles between yesterday’s scan and today’s. Every component in the group loads that file. Each source file still names the token, so the binding check passes.",
      unknown: "Whether 20px was intended. No open proposal changes the agreement to 20px.",
      pick: "Revert the override in one pull request.",
      path: "fix",
    },
    "target-size": {
      title: (e, o) => `Tap target measures ${times(o)} where ${times(e)} is agreed`,
      concern: "behavior",
      cause: "No single cause found.",
      rests:
        "The components share no changed file, and they began failing in different scans. The measurement is the same. The reasons are probably not.",
      unknown: "Whether any two of them share a fix.",
      pick: "Treat these one at a time.",
    },
    "action-name": {
      title: () => "A control has no accessible name",
      concern: "accessibility",
      cause: "Each component renders an icon-only control and passes it no label.",
      rests: "All four use the shared icon button. They were already failing in yesterday’s scan.",
      unknown: "What each control should be called. That takes someone who knows the screen.",
      pick: "Ask each area’s accessibility owners for a name.",
    },
    "axe-clean": {
      title: (_, o) => `Axe reports ${o}`,
      concern: "accessibility",
      cause: "The muted text colour on the new banner style falls below 4.5:1.",
      rests: "Both violations in each scenario are colour contrast, on the same two elements.",
      unknown: "Whether the three components should share a banner style at all.",
      pick: "Fix the colour in one pull request.",
      path: "fix",
    },
  });

/**
 * @param {string} tag
 * @param {Record<string, string>} [attributes]
 * @param {(Node | string)[]} [children]
 */
function el(tag, attributes = {}, children = []) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}
/** @param {number} n @param {string} one @param {string} [many] */
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

let scope = "all";
let selected = "";

function groups() {
  /** @type {Map<string, Finding[]>} */
  const found = new Map();
  for (const finding of day.findings) {
    if (scope === "mine" && !mine(area(finding))) continue;
    const key = `${finding.requirement}|${finding.expected}|${finding.observed}`;
    found.set(key, [...(found.get(key) ?? []), finding]);
  }
  return [...found]
    .map(([key, all]) => ({
      key,
      all,
      open: all.filter((f) => f.state === "open"),
      pending: all.filter((f) => f.state === "change-pending"),
      verified: all.filter((f) => f.state === "verified"),
      components: new Set(all.map((f) => f.contract)),
      areas: [...new Set(all.map(area))].sort(),
      copy: COPY[all[0]?.requirement ?? ""],
      first: all[0],
    }))
    .filter((group) => group.open.length + group.pending.length > 0)
    .sort((a, b) => b.open.length - a.open.length);
}

function render() {
  const all = groups();
  const current = all.find((group) => group.key === selected) ?? all[0];
  selected = current?.key ?? "";
  const open = all.reduce((sum, group) => sum + group.open.length, 0);
  const headline = document.querySelector("#headline");
  if (headline)
    headline.textContent = `${count(all.length, "cause")} behind ${count(open, "open finding")}${
      scope === "mine" ? " on your components" : ""
    }`;

  document.querySelector(".groups")?.replaceChildren(
    ...all.map((group) => {
      const yours = group.open.filter((f) => mine(area(f))).length;
      const bar = el("span", { class: "bar", role: "img" });
      bar.setAttribute(
        "aria-label",
        group.areas
          .map((name) => `${name} ${group.all.filter((f) => area(f) === name).length}`)
          .join(", "),
      );
      for (const name of group.areas) {
        const part = el("i", mine(name) ? { "data-mine": "" } : {});
        part.style.flex = String(group.all.filter((f) => area(f) === name).length);
        bar.append(part);
      }
      const concern = group.copy?.concern ?? "";
      const card = el("button", { class: "group", type: "button", "data-concern": concern }, [
        el("span", { class: "count" }, [String(group.open.length)]),
        el("strong", {}, [
          group.copy?.title(group.first?.expected ?? "", group.first?.observed ?? "") ?? "",
        ]),
        el("span", { class: "seam-concern", "data-concern": concern }, [concern]),
        el("span", {}, [
          `${count(group.components.size, "component")} in ${count(group.areas.length, "product area")}${
            scope === "all" && yours ? ` · ${yours} on yours` : ""
          }`,
        ]),
        bar,
      ]);
      if (group.key === selected) card.setAttribute("aria-current", "true");
      card.addEventListener("click", () => {
        selected = group.key;
        render();
        document.querySelector("#detail")?.scrollIntoView({ block: "nearest" });
      });
      return card;
    }),
  );
  const detail = document.querySelector("#detail");
  if (detail && current) detail.replaceChildren(...describe(current));
}

/** @param {ReturnType<typeof groups>[number]} group */
function describe(group) {
  const { copy, first, all, open, pending, verified } = group;
  const today = all.filter((f) => f.since === TODAY).length;
  const signers = new Set(group.areas.flatMap(people));
  const title = copy?.title(first?.expected ?? "", first?.observed ?? "") ?? "";
  const concern = copy?.concern ?? "";
  // Orange only when the viewer is one of the people who can decide.
  const yours = group.areas.some(mine);

  const facts = el("ul", { class: "facts" }, [
    el("li", {}, [
      "The same requirement, ",
      el("code", {}, [first?.requirement ?? ""]),
      `, failed in all ${all.length}.`,
    ]),
    el("li", {}, [`Every one expected ${first?.expected} and observed ${first?.observed}.`]),
    today === all.length
      ? el("li", {}, [
          `All ${all.length} first failed in today’s 9:00 AM scan. None failed the day before.`,
        ])
      : el("li", { "data-mixed": "" }, [
          `${today} first failed in today’s scan and ${all.length - today} were already failing. They did not begin together.`,
        ]),
    ...(pending.length
      ? [
          el("li", { "data-mixed": "" }, [
            `${count(pending.length, "finding")} already ${pending.length === 1 ? "has" : "have"} a fix open and wait for a scan.`,
          ]),
        ]
      : []),
  ]);

  const record = el("p", { class: "record", role: "status" });
  /** @param {string} id @param {string} name @param {string} what @param {string} action @param {string} done */
  const path = (id, name, what, action, done) => {
    const button = el(
      "button",
      { class: `seam-button${copy?.path === id ? " primary" : ""}`, type: "button" },
      [action],
    );
    button.addEventListener("click", () => {
      record.textContent = `Simulated: ${done} Nothing was posted.`;
    });
    return el("section", { class: "path" }, [
      el("h3", {}, [
        name,
        ...(copy?.path === id ? [el("span", { class: "badge" }, ["Agent suggests"])] : []),
      ]),
      el("p", {}, [what]),
      button,
    ]);
  };

  return [
    el("section", { class: "panel", "data-concern": concern }, [
      el("p", { class: "seam-inline" }, [
        el("span", { class: "seam-concern", "data-concern": concern }, [concern]),
        el("span", { class: "seam-label" }, [
          `${first?.requirement} · ${first?.expected} expected · ${first?.observed} observed`,
        ]),
      ]),
      el("h2", { class: "title" }, [title]),
      el("dl", { class: "stats" }, [
        ...[
          [open.length, "open"],
          [pending.length, "fix pending"],
          [verified.length, "verified"],
          [group.components.size, "components"],
          [group.areas.length, "product areas"],
        ].map(([n, label]) =>
          el("div", { "data-stat": String(label), ...(n === 0 ? { "data-zero": "" } : {}) }, [
            el("dt", {}, [String(label)]),
            el("dd", {}, [String(n)]),
          ]),
        ),
      ]),
    ]),
    el("section", { class: "panel" }, [
      el("div", { class: "head" }, [
        el("h2", {}, ["What the scan measured"]),
        el("span", { class: "meta" }, ["from scripts"]),
      ]),
      facts,
      ...(first?.requirement === "padding-rendered"
        ? [
            el("div", { class: "example" }, [
              ...[
                ["Agreed", first.expected],
                ["Measured", first.observed],
              ].map(([label, pad]) => {
                const swatch = el("div", { class: "swatch" }, [el("span", {}, ["Card content"])]);
                swatch.style.setProperty("--pad", String(pad));
                return el("figure", {}, [
                  swatch,
                  el("figcaption", { class: "meta" }, [`${label} · ${pad} of padding`]),
                ]);
              }),
            ]),
          ]
        : []),
    ]),
    el("section", { class: "panel reading" }, [
      el("div", { class: "head" }, [
        el("h2", {}, ["An agent’s reading of the cause"]),
        el("span", { class: "meta" }, ["simulated · a guess, not a measurement"]),
      ]),
      el("p", { class: "pick" }, [copy?.cause ?? ""]),
      el("dl", { class: "reasons" }, [
        el("div", {}, [el("dt", {}, ["Rests on"]), el("dd", {}, [copy?.rests ?? ""])]),
        el("div", {}, [el("dt", {}, ["Could not check"]), el("dd", {}, [copy?.unknown ?? ""])]),
        el("div", {}, [el("dt", {}, ["Suggests"]), el("dd", {}, [copy?.pick ?? ""])]),
      ]),
    ]),
    el("section", { class: "panel", ...(yours ? { "data-state": "needs-person" } : {}) }, [
      el("div", { class: "head" }, [
        el("h2", {}, [`One decision, or ${open.length}`]),
        yours
          ? el("span", { class: "status", "data-state": "needs-person" }, [
              "Needs a person · you can decide",
            ])
          : el("span", { class: "status" }, ["Waiting on another team"]),
      ]),
      el("div", { class: "paths" }, [
        path(
          "fix",
          "Fix the code",
          `One pull request. The agreement does not change, so nobody signs. The ${count(open.length, "finding")} close when a later scan passes.`,
          "Ask for one fix",
          `a single fix was requested for “${title}”, naming all ${count(open.length, "open finding")}.`,
        ),
        path(
          "agree",
          "Change the agreement",
          `One proposal that edits ${count(group.components.size, "contract")}. It needs appearance, behavior and accessibility in ${count(group.areas.length, "product area")}: ${count(signers.size, "possible signer")}.`,
          `Propose ${first?.observed}`,
          `one proposal was drafted to change ${count(group.components.size, "contract")} to ${first?.observed}. It has no signatures yet.`,
        ),
        path(
          "except",
          "Accept it for now",
          `A signed exception with a reason and an end date. The ${count(open.length, "failure")} stay visible until then.`,
          "Draft an exception",
          `an exception was drafted for ${count(group.components.size, "component")}. It needs a reason and signatures before it counts.`,
        ),
      ]),
      record,
    ]),
    el("section", { class: "panel" }, [
      el("div", { class: "head" }, [
        el("h2", {}, ["Where it shows up"]),
        el("span", { class: "meta" }, ["each finding keeps its own link"]),
      ]),
      el("div", { class: "areas" }, [
        ...group.areas.map((name) => {
          const here = all.filter((f) => area(f) === name && f.state !== "verified");
          return el("details", {}, [
            el("summary", {}, [
              el("strong", {}, [name]),
              el("span", { class: "badge", ...(mine(name) ? { "data-mine": "" } : {}) }, [
                mine(name) ? "Yours" : "Another team’s",
              ]),
              el("span", { class: "meta" }, [
                `${count(new Set(here.map((f) => f.contract)).size, "component")} · ${count(here.length, "finding")} · ${people(name).join(", ")}`,
              ]),
            ]),
            el("ul", { class: "findings" }, [
              ...here.map((f) =>
                el("li", {}, [
                  el("a", { href: `#${f.contract}/${f.requirement}/${f.scenario}` }, [
                    f.scenario,
                    el("span", { "data-state": f.state }, [
                      f.state === "open" ? "open" : "fix pending",
                    ]),
                  ]),
                ]),
              ),
            ]),
          ]);
        }),
      ]),
    ]),
  ];
}

for (const button of document.querySelectorAll("button[data-scope]")) {
  button.addEventListener("click", () => {
    scope = button.getAttribute("data-scope") ?? "all";
    for (const other of document.querySelectorAll("button[data-scope]"))
      other.setAttribute("aria-pressed", String(other === button));
    render();
  });
}
render();
