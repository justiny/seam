// Seam's base elements. Plain custom elements: no framework, no bundler, no shadow tree.
// Each one renders ordinary HTML into the page, so the browser's own semantics do the work.

import { dataUrl, getData } from "./api.js";

/**
 * @param {string} tag
 * @param {Record<string, string>} [attributes]
 * @param {(Node | string)[]} [children]
 */
export function el(tag, attributes = {}, children = []) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

/** Reload this GET page with its selection intact. Never replay a write. */
export function retryRead() {
  const retry = el("seam-button", {}, ["Retry"]);
  retry.addEventListener("click", () => location.reload());
  return retry;
}

let nextId = 0;
/** @param {string} prefix */
const uid = (prefix) => `${prefix}-${++nextId}`;

/** The brand mark. The demo page carries a copy; a test keeps the two the same. */
const MARK = `<svg class="seam-mark" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path class="seam-mark-panel" d="M11 1H5a4 4 0 0 0-4 4v12a4 4 0 0 0 4 4h6z"/><path class="seam-mark-panel" d="M11 1h6a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4h-6z"/><rect class="seam-mark-stitch" data-concern="appearance" x="7" y="5" width="8" height="2" rx="1"/><rect class="seam-mark-stitch" data-concern="behavior" x="7" y="10" width="8" height="2" rx="1"/><rect class="seam-mark-stitch" data-concern="accessibility" x="7" y="15" width="8" height="2" rx="1"/></svg>`;

/**
 * A hosted copy shows somebody else's project. Its pages say so in a meta tag, and every
 * screen opens with that line. A local server shows the reader's own project and has no tag.
 */
const EXAMPLE = document.querySelector('meta[name="seam-example"]')?.getAttribute("content");

/** The screens the top bar links to, in order. */
export const SCREENS = [
  { id: "home", label: "Overview", href: "/" },
  { id: "drift", label: "Findings", href: "/drift.html" },
  { id: "contract", label: "Reviews", href: "/contract.html" },
  { id: "lenses", label: "Components", href: "/lenses.html" },
  { id: "ledger", label: "History", href: "/ledger.html" },
];

/** Count only confirmed team work. Screens already loading a list supply its count. */
export class SeamShell extends HTMLElement {
  static observedAttributes = ["active", "app", "drift-count", "review-count"];
  /** @type {HTMLElement | undefined} */
  #nav;

  connectedCallback() {
    if (this.#nav !== undefined) return;
    const main = el("main", { class: "seam-main", id: "seam-main", tabindex: "-1" });
    main.append(...this.childNodes);
    if (EXAMPLE) main.prepend(el("p", { class: "seam-notice seam-example" }, [EXAMPLE]));
    this.#nav = el("nav", { class: "seam-nav", "aria-label": "Seam" });
    const brand = el("strong", {}, ["Seam"]);
    brand.insertAdjacentHTML("afterbegin", MARK);
    this.#nav.append(
      el("div", { class: "seam-nav-name" }, [brand, el("span")]),
      el("ul", {}, [
        ...SCREENS.map(({ href, label }) =>
          el("li", {}, [el("a", { href }, [el("span", {}, [label])])]),
        ),
      ]),
    );
    this.append(
      el("a", { class: "seam-skip", href: "#seam-main" }, ["Skip to content"]),
      this.#nav,
      main,
    );
    this.#render();
    if (!this.hasAttribute("counts")) return;
    if (!this.querySelector("seam-drift")) void this.#countFindings();
    const reviewList =
      this.querySelector("seam-contract") &&
      !/^[1-9]\d*$/.test(new URLSearchParams(location.search).get("pull") ?? "");
    if (!reviewList) void this.#countReviews();
  }

  async #countFindings() {
    try {
      /** @type {import("./api.js").Envelope<{ github: {status:string}, findings: { state: string }[] }>} */
      const { data, latestScan } = await getData("/api/findings");
      if (latestScan && data.github.status === "ok") {
        this.setAttribute(
          "drift-count",
          String(data.findings.filter((f) => f.state === "open").length),
        );
      }
    } catch {
      // A missing count leaves the link usable.
    }
  }

  async #countReviews() {
    try {
      /** @type {import("./api.js").Envelope<{github:{status:string},pulls:unknown[]}>} */
      const { data } = await getData("/api/pulls");
      if (data.github.status === "ok") this.setAttribute("review-count", String(data.pulls.length));
    } catch {
      // Reviews can explain an unavailable queue without blocking other screens.
    }
  }

  attributeChangedCallback() {
    this.#render();
  }

  #render() {
    if (this.#nav === undefined) return;
    const active = this.getAttribute("active");

    const project = this.getAttribute("app")?.trim() || "Local project";
    const screen = SCREENS.find((item) => item.id === active);
    const crumb = this.querySelector("[data-breadcrumb]");
    // A page inside a screen, such as an agreement inside Components, names itself last.
    const page = this.getAttribute("page");
    if (crumb && screen)
      crumb.textContent = `${project} / ${screen.label}${page ? ` / ${page}` : ""}`;
    const name = this.#nav.querySelector(".seam-nav-name span");
    if (name) name.textContent = project;
    // Keep the same links under the pointer and keyboard focus as counts arrive.
    for (const { id, href } of SCREENS) {
      const link = this.#nav.querySelector(`a[href="${href}"]`);
      if (!(link instanceof HTMLAnchorElement)) continue;
      if (id === active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
      if (id !== "drift" && id !== "contract") continue;
      const count = this.getAttribute(id === "drift" ? "drift-count" : "review-count");
      link.querySelector(".seam-nav-count")?.remove();
      if (count !== null && /^\d+$/.test(count)) {
        const label = id === "drift" ? "open findings" : "open pull requests changing signed files";
        link.setAttribute("aria-description", label);
        link.title = label;
        link.append(el("span", { class: "seam-nav-count" }, [count]));
      } else {
        link.removeAttribute("aria-description");
        link.removeAttribute("title");
      }
    }
  }
}

/**
 * `<seam-button variant="primary" href="..." disabled>Label</seam-button>`. It renders a real
 * button, or a real link when it has an href, at least 44 by 44 px. With `pressed="true"` or
 * `pressed="false"` it is a toggle, as a filter is.
 */
export class SeamButton extends HTMLElement {
  static observedAttributes = ["disabled", "href", "pressed"];
  /** @type {HTMLElement | undefined} */
  #control;

  connectedCallback() {
    if (this.#control !== undefined) return;
    const href = this.getAttribute("href");
    this.#control =
      href === null
        ? el("button", { class: "seam-button", type: "button" })
        : el("a", { class: "seam-button", href });
    this.#control.append(...this.childNodes);
    // Going somewhere reads as a link with an arrow. Only an action is a pill (ADR 0037).
    if (href !== null && !this.hasAttribute("variant") && !this.hasAttribute("pressed")) {
      const label = this.#control.textContent?.trim() ?? "";
      this.dataset.link = /^https?:/.test(href) ? "out" : /^Back\b/.test(label) ? "back" : "in";
    }
    this.append(this.#control);
    // A disabled button stays focusable, so a keyboard user can find it and hear why.
    this.#control.addEventListener(
      "click",
      (event) => {
        if (this.hasAttribute("disabled")) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      },
      { capture: true },
    );
    this.#sync();
  }

  attributeChangedCallback() {
    this.#sync();
  }

  #sync() {
    if (this.#control === undefined) return;
    if (this.hasAttribute("disabled")) this.#control.setAttribute("aria-disabled", "true");
    else this.#control.removeAttribute("aria-disabled");
    const pressed = this.getAttribute("pressed");
    if (pressed === null) this.#control.removeAttribute("aria-pressed");
    else this.#control.setAttribute("aria-pressed", pressed === "true" ? "true" : "false");
  }
}

/**
 * `<seam-tabs label="Lenses">` holding `<section data-label="Canvas">` panels. It follows the
 * ARIA tabs pattern: arrow keys move between tabs, Home and End jump, and Tab leaves the list.
 */
export class SeamTabs extends HTMLElement {
  /** @type {HTMLElement[]} */
  #tabs = [];
  /** @type {HTMLElement[]} */
  #panels = [];

  connectedCallback() {
    if (this.#tabs.length > 0) return;
    this.#panels = [...this.children].filter(
      /** @returns {child is HTMLElement} */
      (child) => child instanceof HTMLElement && child.dataset.label !== undefined,
    );
    const list = el("div", {
      class: "seam-tablist",
      role: "tablist",
      "aria-label": this.getAttribute("label") ?? "Views",
    });
    this.#tabs = this.#panels.map((panel) => {
      const tab = el(
        "button",
        { class: "seam-tab", type: "button", role: "tab", id: uid("seam-tab") },
        [panel.dataset.label ?? ""],
      );
      panel.id ||= uid("seam-panel");
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tab.id);
      panel.tabIndex = 0;
      tab.setAttribute("aria-controls", panel.id);
      tab.addEventListener("click", () => this.select(this.#tabs.indexOf(tab)));
      return tab;
    });
    list.append(...this.#tabs);
    list.addEventListener("keydown", (event) => this.#onKey(event));
    this.prepend(list);
    this.select(Math.max(0, Number(this.getAttribute("selected") ?? 0)));
  }

  /** @param {number} index */
  select(index) {
    const chosen = Math.min(Math.max(index, 0), this.#tabs.length - 1);
    this.#tabs.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(i === chosen));
      // Only the selected tab is in the page's tab order.
      tab.tabIndex = i === chosen ? 0 : -1;
    });
    this.#panels.forEach((panel, i) => {
      panel.hidden = i !== chosen;
    });
    this.dispatchEvent(new CustomEvent("seam-select", { detail: { index: chosen } }));
  }

  /** @param {KeyboardEvent} event */
  #onKey(event) {
    const current = this.#tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true");
    const last = this.#tabs.length - 1;
    /** @type {Record<string, number>} */
    const moves = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current === 0 ? last : current - 1,
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    this.select(next);
    this.#tabs[next]?.focus();
  }
}

/** The states a status can show, with the words a person reads. */
export const STATES = {
  open: "Open",
  "change-pending": "Change pending",
  verified: "Verified",
  excepted: "Excepted",
  dismissed: "Dismissed",
  "needs-person": "Needs a person",
  pass: "Pass",
  fail: "Fail",
  "not-checked": "Not checked",
  signed: "Signed",
  pending: "Pending",
  skipped: "Skipped",
};

/** `<seam-status state="change-pending">`. A mark and a word. The word is the meaning. */
export class SeamStatus extends HTMLElement {
  static observedAttributes = ["state"];

  connectedCallback() {
    this.#render();
  }

  attributeChangedCallback() {
    this.#render();
  }

  #render() {
    const state = this.getAttribute("state") ?? "";
    const word = Object.hasOwn(STATES, state)
      ? STATES[/** @type {keyof typeof STATES} */ (state)]
      : state;
    this.replaceChildren(
      el("span", { class: "seam-status-mark", "aria-hidden": "true" }),
      el("span", {}, [word]),
    );
  }
}

/**
 * `<seam-row heading="Padding" detail="checkout-default" state="open" href="...">`. One line
 * of a list, placed inside an `li`. With an href the whole row is a link.
 */
export class SeamRow extends HTMLElement {
  static observedAttributes = [
    "heading",
    "detail",
    "state",
    "href",
    "current",
    "concern",
    "component",
    "scenario",
    "action",
  ];

  connectedCallback() {
    this.#render();
  }

  attributeChangedCallback() {
    if (this.isConnected) this.#render();
  }

  #render() {
    const href = this.getAttribute("href");
    const state = this.getAttribute("state");
    const detail = this.getAttribute("detail");
    const top = el("span", { class: "seam-row-top" }, [
      el("span", { class: "seam-row-heading" }, [this.getAttribute("heading") ?? ""]),
    ]);
    const concern = this.getAttribute("concern");
    if (concern && ["appearance", "behavior", "accessibility"].includes(concern)) {
      top.prepend(el("span", { class: "seam-concern", "data-concern": concern }, [concern]));
    }
    if (state !== null) top.append(el("seam-status", { state }));
    const row =
      href === null ? el("div", { class: "seam-row" }) : el("a", { class: "seam-row", href });
    if (href !== null && this.hasAttribute("current")) row.setAttribute("aria-current", "true");
    row.append(top);
    const tags = el("span", { class: "seam-tags" });
    for (const attr of ["component", "scenario"]) {
      const value = this.getAttribute(attr);
      if (value) tags.append(el("span", {}, [value]));
    }
    if (tags.childElementCount) row.append(tags);
    if (detail !== null) row.append(el("span", { class: "seam-row-detail" }, [detail]));
    const action = this.getAttribute("action");
    if (href && action)
      row.append(
        el("span", { class: "seam-row-action" }, [
          action,
          el("span", { "aria-hidden": "true" }, [" →"]),
        ]),
      );
    this.replaceChildren(row);
  }
}

/**
 * How long ago, in plain words.
 * @param {Date} then
 * @param {Date} now
 */
export function ago(then, now) {
  const minutes = Math.max(0, Math.round((now.getTime() - then.getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

/**
 * `<seam-coverage checked="6" not-checked="2" build="4f2c1a0…" time="2026-12-14T04:15:40Z">`.
 * It prints scenarios checked, scenarios not checked, the build and the scan time. With
 * `src="/api/coverage"` it reads them from any API response instead.
 */
export class SeamCoverage extends HTMLElement {
  static observedAttributes = ["checked", "not-checked", "build", "time", "now"];

  connectedCallback() {
    this.#render();
    const src = this.getAttribute("src");
    if (src !== null) void this.#load(src);
  }

  attributeChangedCallback() {
    if (this.isConnected) this.#render();
  }

  /** @param {string} src */
  async #load(src) {
    try {
      const response = await fetch(dataUrl(src));
      /** @type {unknown} */
      const body = await response.json();
      if (!response.ok) throw new Error();
      const project = /** @type {{data?: {projectName?: unknown}} | null} */ (body)?.data
        ?.projectName;
      if (typeof project === "string") this.closest("seam-shell")?.setAttribute("app", project);
      this.show(body);
    } catch {
      this.replaceChildren("Coverage unavailable");
    }
  }

  /**
   * Fills the line from the envelope every API response carries.
   * @param {unknown} envelope
   */
  show(envelope) {
    /** @param {unknown} value @param {string} key @returns {unknown} */
    const field = (value, key) =>
      typeof value === "object" && value !== null && key in value
        ? /** @type {Record<string, unknown>} */ (value)[key]
        : undefined;
    const scan = field(envelope, "latestScan");
    const coverage = field(envelope, "coverage");
    const checked = field(coverage, "checked");
    const notChecked = field(coverage, "notChecked");
    const build = field(scan, "build");
    const time = field(scan, "time");
    if (
      !Array.isArray(checked) ||
      !Array.isArray(notChecked) ||
      typeof build !== "string" ||
      typeof time !== "string"
    ) {
      for (const name of ["checked", "not-checked", "build", "time"]) this.removeAttribute(name);
      this.#render();
      return;
    }
    this.setAttribute("checked", String(checked.length));
    this.setAttribute("not-checked", String(notChecked.length));
    this.setAttribute("build", build);
    this.setAttribute("time", time);
  }

  #render() {
    const checked = this.getAttribute("checked");
    const notChecked = this.getAttribute("not-checked");
    const build = this.getAttribute("build");
    const time = this.getAttribute("time");
    if (checked === null || notChecked === null || build === null || time === null) {
      // Nothing scanned is not the same as nothing wrong, so it is said out loud.
      this.replaceChildren("No scan yet · nothing has been checked");
      return;
    }
    const then = new Date(time);
    const nowText = this.getAttribute("now");
    const now = nowText === null ? new Date() : new Date(nowText);
    const gap = el("span", {}, [`${notChecked} not checked`]);
    if (notChecked !== "0") gap.className = "seam-coverage-gap";
    this.replaceChildren(
      `${checked} ${checked === "1" ? "scenario" : "scenarios"} checked · `,
      gap,
      ` · build ${build.slice(0, 7)} · `,
      el("time", { datetime: then.toISOString(), title: then.toISOString() }, [ago(then, now)]),
    );
  }
}

customElements.define("seam-shell", SeamShell);
customElements.define("seam-button", SeamButton);
customElements.define("seam-tabs", SeamTabs);
customElements.define("seam-status", SeamStatus);
customElements.define("seam-row", SeamRow);
customElements.define("seam-coverage", SeamCoverage);

/** A check distribution. Require all counts so missing data never implies success. */
export class SeamTrack extends HTMLElement {
  static observedAttributes = ["pass", "needs-person", "excepted", "fail"];

  connectedCallback() {
    this.#render();
  }

  attributeChangedCallback() {
    if (this.isConnected) this.#render();
  }

  #render() {
    const labels = ["passed", "need a person", "excepted", "failed"];
    const segments = SeamTrack.observedAttributes.map((name, index) => {
      const raw = this.getAttribute(name);
      return { name, count: raw && /^\d+$/.test(raw) ? Number(raw) : NaN, label: labels[index] };
    });
    if (segments.some((s) => !Number.isSafeInteger(s.count))) {
      this.replaceChildren("Check results unavailable");
      return;
    }
    const present = segments.filter((s) => s.count > 0);
    if (!present.length) {
      this.replaceChildren("No checks recorded");
      return;
    }
    const bar = el("span", { class: "seam-track-bar", "aria-hidden": "true" });
    for (const { name, count } of present) {
      const segment = el("span", { "data-state": name });
      segment.style.flexGrow = String(count);
      bar.append(segment);
    }
    const summary = present
      .map(
        ({ count, label, name }) =>
          `${count} ${name === "needs-person" && count === 1 ? "needs a person" : label}`,
      )
      .join(" · ");
    this.replaceChildren(bar, el("span", { class: "seam-mono" }, [summary]));
  }
}
customElements.define("seam-track", SeamTrack);
