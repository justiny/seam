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
/** @typedef {{ h: number, g: number }} Layout */
/** What shoppers have today, and the options to set beside it. Each option is a route. */
const NOW = { h: 40, g: 20 };
const SIGNED = 44;
const RECOMMENDED = "components/compact";
const options = new Map([
  [
    RECOMMENDED,
    {
      h: 48,
      g: 12,
      target: 48,
      title: "Agent recommendation",
      source: "Agent-built · commit e91b7c2",
    },
  ],
  [
    "components/proposed",
    { h: 48, g: 20, target: 48, title: "Luis’s proposal", source: "Proposal 12 · commit d203f18" },
  ],
  [
    "components/signed",
    { h: 44, g: 20, target: SIGNED, title: "Signed fix", source: "Fix branch · commit 7be0d55" },
  ],
]);
// The fictional 320px screen ends 2px below the renewal price in the signed layout.
const FOLD = 299;
const links = document.querySelectorAll("nav a");
const routes = new Set([
  "overview",
  "findings",
  "reviews",
  "history",
  "components",
  ...options.keys(),
]);
const stage = element(".stage");
stage.style.setProperty("--fold", `${FOLD}px`);
const frames = { now: element('[data-frame="now"]'), next: element('[data-frame="next"]') };
for (const frame of Object.values(frames)) {
  const checkout = /** @type {HTMLTemplateElement} */ (element("#checkout"));
  frame.append(checkout.content.cloneNode(true));
}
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
// What was on screen when Maya decided. Her own words stay separate from it.
let note = "";
let current = "";
// The option on the right, and a dragged value nobody has proposed.
let view = RECOMMENDED;
/** @type {Layout | undefined} */
let tried;

/**
 * @param {HTMLElement} frame
 * @param {Layout} layout
 */
function lay(frame, { h, g }) {
  frame.style.setProperty("--h", `${h}px`);
  frame.style.setProperty("--g", `${g}px`);
  frame.querySelector(".redline")?.setAttribute("data-value", `${h}px`);
}
/**
 * Measure a frame as it is drawn, and say what was found beneath it.
 * @param {"now" | "next"} side
 * @param {Layout} layout
 * @param {number} target
 */
function readout(side, layout, target) {
  const price = frames[side].querySelector(".renewal");
  if (!(price instanceof HTMLElement)) throw new Error("Missing demo element");
  const room = FOLD - price.offsetTop - price.offsetHeight;
  const meets = layout.h >= target;
  const visible = room >= 0;
  const rows = /** @type {const} */ ([
    [
      "Button height",
      `${layout.h}px · ${meets ? `meets ${target}px` : `${target - layout.h}px under ${target}px`}`,
      meets,
    ],
    [
      "Renewal price",
      visible ? `Visible · ${room}px to spare` : `Cut off · ${-room}px below the screen`,
      visible,
    ],
  ]);
  element(`[data-readout="${side}"]`).replaceChildren(
    ...rows.map(([term, found, ok]) => {
      const row = document.createElement("div");
      const value = Object.assign(document.createElement("dd"), { textContent: found });
      value.dataset.state = ok ? "pass" : "fail";
      row.append(Object.assign(document.createElement("dt"), { textContent: term }), value);
      return row;
    }),
  );
  return { meets, visible };
}
/** What Maya can do about the screen on the right, and what each choice sets in motion. */
function choice() {
  const option = tried ? undefined : options.get(view);
  const layout = tried ?? option ?? NOW;
  const target = option?.target ?? 48;
  const { meets, visible } = readout("next", layout, target);
  const outcome = `It ${meets ? "meets" : "misses"} ${target}px and ${
    visible ? "keeps the renewal price visible" : "hides the renewal price"
  }.`;
  if (tried)
    return {
      looking: `You are looking at ${layout.h}px with ${layout.g}px of space, which nobody has proposed. ${outcome}`,
      consequence:
        "You can sign only a proposal. Suggesting this adds a note for Luis and leaves your review open.",
      hint: "A comment is optional.",
      primary: "Suggest this value to Luis",
      changes: false,
    };
  if (view === RECOMMENDED)
    return {
      looking: `You are looking at 48px with less spacing, which the agent recommends. ${outcome}`,
      consequence:
        "Going with it sends Proposal 12 back to Luis and asks for this layout. A signature covers one commit, so nothing is signed until this layout is the proposal.",
      hint: "A comment is optional. The request already says what to change.",
      primary: "Go with the recommendation",
      changes: false,
    };
  if (view === "components/proposed")
    return {
      looking: `You are looking at Luis’s proposal as it stands. ${outcome}`,
      consequence:
        "Signing approves commit d203f18 for appearance. Request changes sends it back to Luis.",
      hint: "Optional when you sign. Required when you request changes.",
      primary: "Sign for appearance",
      changes: true,
    };
  return {
    looking: `You are looking at the 44px signed fix. ${outcome} The agreement would stay as it is.`,
    consequence: "To keep 44px, request changes and say so. Proposal 12 goes back to Luis.",
    hint: "Required when you request changes.",
    primary: "",
    changes: true,
  };
}
function compare() {
  const option = tried ? undefined : options.get(view);
  const layout = tried ?? option ?? NOW;
  lay(frames.now, NOW);
  lay(frames.next, layout);
  readout("now", NOW, SIGNED);
  const now = choice();
  element("#next-title").textContent = option?.title ?? "Your own value";
  element("#next-source").textContent = option?.source ?? "Tried in this page · not a build";
  element("#code").textContent = `.choose { height: ${layout.h}px; margin-top: ${layout.g}px; }`;
  for (const key of /** @type {const} */ (["h", "g"])) {
    /** @type {HTMLInputElement} */ (element(`#try-${key}`)).value = String(layout[key]);
    element(`#out-${key}`).textContent = `${layout[key]}px`;
  }
  for (const link of document.querySelectorAll("[data-options] a")) {
    if (!tried && link.getAttribute("href") === `#${view}`)
      link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }
  element("#looking").textContent = now.looking;
  element("#consequence").textContent = now.consequence;
  element("#compare-hint").textContent = `${now.hint} In this demo nothing posts anywhere.`;
  element("#compare-primary").textContent = now.primary;
  element("#compare-primary").hidden = now.primary === "";
  element("#compare-changes").hidden = !now.changes;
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
    if (nav && link.getAttribute("href") === `#${screen}`)
      link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (screen === "components") {
    // The bare route opens on the recommendation. A new route drops a dragged value.
    view = options.has(path) ? path : RECOMMENDED;
    tried = undefined;
    element("#suggested").textContent = "";
    compare();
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
  text("note", note);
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
 * @param {string} [seen]
 */
function record(what, quote, seen = "") {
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
  if (seen) body.append(Object.assign(document.createElement("p"), { textContent: seen }));
  body.append(
    Object.assign(document.createElement("p"), {
      className: "meta",
      textContent: "d203f18 · simulated",
    }),
  );
  entry.append(time, who, body);
  trail.prepend(entry);
}
const compareWords = /** @type {HTMLTextAreaElement} */ (element("#compare-words"));
/**
 * One decision, whichever screen it is made on.
 * @param {"signed" | "changes"} kind
 * @param {{ words: HTMLTextAreaElement, error: HTMLElement, record: HTMLElement, seen?: string, asked?: boolean }} from
 */
function review(kind, from) {
  const said = from.words.value.trim();
  // A request for changes needs a reason someone else can act on.
  from.error.hidden = kind === "signed" || from.asked === true || said !== "";
  if (!from.error.hidden) return from.words.focus();
  comment = said;
  note = from.seen ?? "";
  response = kind;
  record(responses[kind].entry, comment, note);
  update();
  from.record.focus();
}
const reviews = { words, error: element("#error"), record: element("#record") };
const compared = {
  words: compareWords,
  error: element("#compare-error"),
  record: element("#compare-record"),
};
element("#approve").onclick = () => review("signed", reviews);
element("#challenge").onclick = () => review("changes", reviews);
element("#compare-primary").onclick = () => {
  if (tried) {
    record(`Suggested ${tried.h}px with ${tried.g}px of space to Luis.`, compareWords.value.trim());
    compareWords.value = "";
    update();
    element("#suggested").textContent = "Suggestion added to History. Your review is still open.";
  } else if (view === RECOMMENDED) {
    review("changes", {
      ...compared,
      asked: true,
      seen: "Followed the agent’s recommendation: 48px with 12px of space.",
    });
  } else {
    review("signed", {
      ...compared,
      seen: "The agent recommended a different layout: 48px with 12px of space.",
    });
  }
};
element("#compare-changes").onclick = () =>
  review("changes", {
    ...compared,
    seen: view === "components/signed" && !tried ? "Asked to keep the signed 44px." : "",
  });
for (const key of /** @type {const} */ (["h", "g"])) {
  element(`#try-${key}`).addEventListener("input", (event) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    const layout = { ...(tried ?? options.get(view) ?? NOW), [key]: Number(event.target.value) };
    // A dragged value that matches an option is that option again.
    const match = [...options].find(([, option]) => option.h === layout.h && option.g === layout.g);
    tried = match ? undefined : layout;
    if (match) {
      view = match[0];
      history.replaceState(null, "", `#${view}`);
    }
    element("#suggested").textContent = "";
    compare();
  });
}
element("#overlay").onclick = () => {
  const on = element("#overlay").getAttribute("aria-pressed") !== "true";
  element("#overlay").setAttribute("aria-pressed", String(on));
  stage.dataset.mode = on ? "overlay" : "side";
  element(".wipe").hidden = !on;
};
element("#wipe").addEventListener("input", (event) => {
  if (event.target instanceof HTMLInputElement)
    stage.style.setProperty("--wipe", `${event.target.value}%`);
});
element("#measure").onclick = () => {
  const on = element("#measure").getAttribute("aria-pressed") !== "true";
  element("#measure").setAttribute("aria-pressed", String(on));
  stage.dataset.measure = on ? "on" : "off";
};
element("#withdraw").onclick = () => {
  response = "open";
  note = "";
  record("Withdrew the response to Proposal 12.", "");
  update();
  words.focus();
};
element("#reset").onclick = () => {
  trail.replaceChildren();
  response = "open";
  note = "";
  words.value = "";
  compareWords.value = "";
  element("#error").hidden = true;
  element("#compare-error").hidden = true;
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
update();
render();
