// A separate entry point with no API client. Reviews live only in this document.
/** @param {string} selector */
function element(selector) {
  const node = document.querySelector(selector);
  if (!(node instanceof HTMLElement)) throw new Error("Missing demo element");
  return node;
}
const main = element("main");
const trail = element("#trail");
const words = /** @type {HTMLTextAreaElement} */ (element("#words"));
const layouts = new Map([
  ["components", [40, 20, "Observed layout"]],
  ["components/signed", [44, 20, "Restore the agreement"]],
  ["components/proposed", [48, 20, "Raise the minimum"]],
  ["components/compact", [48, 12, "Recover 8px of space"]],
]);
const links = document.querySelectorAll("nav a, [data-options] a");
const routes = new Set(["overview", "findings", "reviews", "history", ...layouts.keys()]);
// What Maya's latest response says in each place it appears. One decision, one wording.
const responses = {
  open: {
    state: "needs-person",
    label: "Needs you",
    line: "waiting for Maya · you",
    signed: "1 of 3 signed",
    role: "You are Maya and you sign for appearance. Behavior is signed. Accessibility is waiting for Noor.",
    history:
      "Revision 3 remains in effect. Proposal 12 is waiting for you and for Noor. Nobody has evidence yet that a larger target reduces selection errors.",
  },
  signed: {
    state: "pass",
    label: "Signed",
    line: "signed by Maya · you · d203f18",
    signed: "2 of 3 signed",
    verdict: "You signed Proposal 12 for appearance",
    summary: "You signed Proposal 12 for appearance. It still waits for Noor.",
    followup:
      "Luis repeats the mobile check once the layout changes and reports to all three owners.",
    role: "You signed for appearance. Behavior is signed. Accessibility is still waiting for Noor, so the agreement has not changed.",
    history:
      "Revision 3 remains in effect. You signed Proposal 12, and it still waits for Noor. Nobody has evidence yet that a larger target reduces selection errors.",
    entry: "Signed Proposal 12 for appearance.",
  },
  changes: {
    state: "changes",
    label: "Changes requested",
    line: "requested by Maya · you · d203f18",
    signed: "1 of 3 signed · changes requested",
    verdict: "You sent Proposal 12 back to Luis",
    summary: "You requested changes to Proposal 12.",
    followup: "Luis brings back a layout that keeps the renewal price visible at 48px.",
    role: "You requested changes for appearance. The proposal goes back to Luis, and 44px stays in effect.",
    history:
      "Revision 3 remains in effect. You sent Proposal 12 back to Luis. Nobody has evidence yet that a larger target reduces selection errors.",
    entry: "Requested changes to Proposal 12.",
  },
};
/** @type {keyof typeof responses} */
let response = "open";
let comment = "";
let current = "";

function measure() {
  const sample = element(".sample");
  const price = element(".renewal");
  const preview = element(".preview");
  const edge =
    preview.getBoundingClientRect().top +
    preview.clientTop +
    parseFloat(getComputedStyle(preview, "::after").top);
  element("#result").textContent =
    price.getBoundingClientRect().bottom > edge
      ? "The renewal line crosses the visible boundary."
      : "The full renewal line fits.";
  element("#code").textContent =
    `.choose { height: ${sample.offsetHeight}px; margin-top: ${getComputedStyle(sample).marginTop}; }`;
}
function title() {
  document.title = `${element("[data-screen]:not([hidden]) h1:not([hidden])").textContent} · Seam demo`;
}
function render() {
  const route = location.hash.slice(1);
  const path = routes.has(route) ? route : "overview";
  const screen = path.split("/")[0];
  for (const page of document.querySelectorAll("[data-screen]")) {
    page.toggleAttribute("hidden", page.getAttribute("data-screen") !== screen);
  }
  for (const link of links) {
    const nav = link.closest("nav");
    if (link.getAttribute("href") === `#${nav ? screen : path}`)
      link.setAttribute("aria-current", nav ? "page" : "true");
    else link.removeAttribute("aria-current");
  }
  const layout = layouts.get(path);
  if (layout) {
    const [height, gap, label] = layout;
    const sample = element(".sample");
    sample.style.height = `${height}px`;
    sample.style.marginTop = `${gap}px`;
    element("#layout").textContent = `${label} · ${height}px`;
    measure();
  }
  title();
  if (current !== screen && (current || route)) {
    main.focus({ preventScroll: true });
    scrollTo(0, 0);
  }
  current = screen ?? "overview";
}
/**
 * @param {string} name
 * @param {(node: HTMLElement) => void} change
 */
function slot(name, change) {
  for (const node of document.querySelectorAll(`[data-slot="${name}"]`))
    if (node instanceof HTMLElement) change(node);
}
/**
 * @param {string} name
 * @param {string} value
 */
function text(name, value) {
  slot(name, (node) => {
    node.textContent = value;
  });
}
function update() {
  const now = responses[response];
  const decided = response !== "open";
  const shown = { open: !decided, decided, touched: trail.childElementCount > 0 };
  for (const node of document.querySelectorAll("[data-when]")) {
    const when = /** @type {keyof typeof shown} */ (node.getAttribute("data-when"));
    node.toggleAttribute("hidden", !shown[when]);
  }
  for (const name of ["maya-state", "maya-seg"])
    slot(name, (node) => node.setAttribute("data-state", now.state));
  text("maya-state", now.label);
  text("maya-line", now.line);
  text("signed-count", now.signed);
  text("role", now.role);
  text("history-lead", now.history);
  text("queue", decided ? "0" : "1");
  text("needs", decided ? "0" : "1");
  text("waiting-count", decided ? "2" : "1");
  for (const name of ["queue", "needs-stat"])
    slot(name, (node) => node.setAttribute("data-state", decided ? "zero" : "needs-person"));
  slot("owner-track", (node) =>
    node.setAttribute(
      "aria-label",
      `Appearance ${now.label.toLowerCase()}, behavior signed, accessibility waiting`,
    ),
  );
  if ("verdict" in now) {
    text("verdict", now.verdict);
    text("summary", now.summary);
    text("followup", now.followup);
    // Keep a missing reason visible. Never write one for the reviewer.
    text("words", comment ? `“${comment}”` : "No comment recorded.");
  }
  title();
}
/**
 * Add to the top of this session's trail. Earlier entries stay as they were written.
 * @param {string} what
 * @param {string} quote
 */
function record(what, quote) {
  const entry = document.createElement("li");
  const time = Object.assign(document.createElement("span"), {
    className: "time",
    textContent: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
  });
  const who = Object.assign(document.createElement("span"), {
    className: "who",
    textContent: "MA",
  });
  who.setAttribute("aria-hidden", "true");
  const body = document.createElement("div");
  const by = Object.assign(document.createElement("p"), { className: "by-line" });
  by.append(
    Object.assign(document.createElement("strong"), { textContent: "Maya · you" }),
    Object.assign(document.createElement("span"), { className: "tag", textContent: "appearance" }),
  );
  body.append(by, Object.assign(document.createElement("p"), { textContent: what }));
  if (quote) body.append(Object.assign(document.createElement("p"), { textContent: `“${quote}”` }));
  body.append(
    Object.assign(document.createElement("p"), {
      className: "meta",
      textContent: "d203f18 · simulated",
    }),
  );
  entry.append(time, who, body);
  trail.prepend(entry);
}
/** @param {"signed" | "changes"} kind */
function review(kind) {
  const error = element("#error");
  comment = words.value.trim();
  // A request for changes needs a reason someone else can act on.
  error.hidden = kind === "signed" || comment !== "";
  if (!error.hidden) return words.focus();
  response = kind;
  record(responses[kind].entry, comment);
  update();
  element("#record").focus();
}
element("#approve").onclick = () => review("signed");
element("#challenge").onclick = () => review("changes");
element("#withdraw").onclick = () => {
  response = "open";
  record("Withdrew the response to Proposal 12.", "");
  update();
  words.focus();
};
element("#reset").onclick = () => {
  trail.replaceChildren();
  response = "open";
  words.value = "";
  element("#error").hidden = true;
  element("details").removeAttribute("open");
  update();
  if (location.hash === "#overview") render();
  location.hash = "overview";
};
element(".seam-skip").onclick = (event) => {
  event.preventDefault();
  main.focus();
};
window.addEventListener("hashchange", render);
window.addEventListener("resize", () => {
  if (current === "components") measure();
});
update();
render();
