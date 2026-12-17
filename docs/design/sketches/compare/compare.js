// A design sketch: nothing here reads a scan or posts a review. The numbers under each screen are
// measured from the page, so dragging a value shows a real layout consequence.

/**
 * @typedef {{ id: string, name: string, h: number, g: number, source: string,
 *   promise: string, badge?: string, signable: boolean }} Option
 */

const NOW = { h: 40, g: 20 };
const SIGNED = 44;

/** @type {Option[]} */
const OPTIONS = [
  {
    id: "compact",
    name: "48px, less spacing",
    h: 48,
    g: 12,
    source: "Preview build · agent-built alternative · commit e91b7c2",
    promise: "Changes the agreement to 48px",
    badge: "Agent recommends",
    signable: true,
  },
  {
    id: "proposed",
    name: "48px, today’s spacing",
    h: 48,
    g: 20,
    source: "Preview build · Proposal 12 · commit d203f18",
    promise: "Changes the agreement to 48px",
    badge: "Luis proposed",
    signable: true,
  },
  {
    id: "fix",
    name: "44px signed fix",
    h: 44,
    g: 20,
    source: "Preview build · fix branch · commit 7be0d55",
    promise: "Keeps the signed 44px",
    signable: true,
  },
];

/**
 * @template {Element} T
 * @param {string} selector
 * @param {new () => T} type
 * @returns {T}
 */
function one(selector, type) {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`Missing ${selector}`);
  return found;
}

const stage = one(".stage", HTMLElement);
const template = one("#checkout", HTMLTemplateElement);
const frames = {
  now: one('[data-frame="now"]', HTMLElement),
  next: one('[data-frame="next"]', HTMLElement),
};
for (const frame of Object.values(frames)) frame.append(template.content.cloneNode(true));

/** Where the renewal price ends, in the frame's own pixels. */
function priceBottom(/** @type {HTMLElement} */ frame) {
  const price = frame.querySelector(".renewal");
  if (!(price instanceof HTMLElement)) throw new Error("Missing the renewal price");
  return price.offsetTop + price.offsetHeight;
}

/** @param {HTMLElement} frame @param {{ h: number, g: number }} layout */
function lay(frame, { h, g }) {
  frame.style.setProperty("--h", `${h}px`);
  frame.style.setProperty("--g", `${g}px`);
  frame.querySelector(".redline")?.setAttribute("data-value", `${h}px`);
}

// The fictional screen ends 2px below the price in the signed layout, as in the demo's story.
lay(frames.now, { h: SIGNED, g: 20 });
const fold = priceBottom(frames.now) + 2;
stage.style.setProperty("--fold", `${fold}px`);
lay(frames.now, NOW);

/** @type {{ option: Option | undefined, h: number, g: number }} */
const state = { option: OPTIONS[0], h: 48, g: 12 };

/** @param {"now" | "next"} side @param {{ h: number, g: number }} layout @param {number} target */
function readout(side, layout, target) {
  const room = fold - priceBottom(frames[side]);
  const rows = [
    [
      "Button height",
      `${layout.h}px`,
      layout.h >= target ? `meets ${target}px` : `${target - layout.h}px under ${target}px`,
      layout.h >= target,
    ],
    [
      "Renewal price",
      room >= 0 ? "Visible" : "Cut off",
      room >= 0 ? `${room}px to spare` : `${-room}px below the screen`,
      room >= 0,
    ],
  ];
  const list = one(`[data-readout="${side}"]`, HTMLElement);
  list.replaceChildren(
    ...rows.map(([term, word, detail, ok]) => {
      const row = document.createElement("div");
      const dt = document.createElement("dt");
      dt.textContent = String(term);
      const dd = document.createElement("dd");
      dd.className = "mark";
      dd.dataset.state = ok ? "pass" : "fail";
      dd.textContent = `${word} · ${detail}`;
      row.append(dt, dd);
      return row;
    }),
  );
  return { meets: layout.h >= target, visible: room >= 0 };
}

const slot = (/** @type {string} */ name) => one(`[data-slot="${name}"]`, HTMLElement);
const signButton = one("#sign", HTMLButtonElement);
const why = one(".why", HTMLElement);
const whyText = one("#why", HTMLTextAreaElement);
const error = one(".error", HTMLElement);
const record = one(".record", HTMLElement);
/** @type {"sign" | "changes" | undefined} */
let asking;

function render() {
  const { option } = state;
  lay(frames.next, state);
  readout("now", NOW, SIGNED);
  const target = option?.id === "fix" ? SIGNED : 48;
  const result = readout("next", state, target);
  const recommended = option?.id === "compact";

  slot("next-title").textContent = option
    ? recommended
      ? "Recommended"
      : option.name
    : "Your own value";
  slot("next-source").textContent =
    option?.source ?? "Tried in this page · not a build · no scan has measured it";
  slot("wipe-next").textContent = option ? option.name : "Your value";
  for (const [key, value] of [
    ["h", state.h],
    ["g", state.g],
  ]) {
    one(`#try-${key}`, HTMLInputElement).value = String(value);
    one(`[data-out="${key}"]`, HTMLElement).textContent = `${value}px`;
  }
  for (const button of document.querySelectorAll(".option"))
    button.setAttribute("aria-checked", String(button.getAttribute("data-id") === option?.id));

  const outcome = `${result.meets ? "meets" : "misses"} ${target}px and ${
    result.visible ? "keeps the renewal price visible" : "hides the renewal price"
  }`;
  slot("looking").textContent = option
    ? `You are looking at “${option.name}”. It ${outcome}. ${option.promise}.`
    : `You are looking at ${state.h}px with ${state.g}px of space, which nobody has proposed. It ${outcome}. You can sign only a proposal.`;
  signButton.textContent = option
    ? recommended
      ? "Sign the recommendation"
      : "Sign this option"
    : "Suggest this value to Luis";
  slot("why-label").textContent =
    asking === "changes"
      ? "What should change? Required."
      : option
        ? "Why this and not the recommendation? Required."
        : "What should Luis know? Optional.";
  why.hidden = asking === undefined;
}

/** @param {Option | undefined} option */
function choose(option) {
  state.option = option;
  if (option) Object.assign(state, { h: option.h, g: option.g });
  asking = undefined;
  whyText.value = "";
  error.hidden = true;
  record.hidden = true;
  render();
}

const options = one(".options", HTMLElement);
for (const option of OPTIONS) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "option";
  button.setAttribute("role", "radio");
  button.dataset.id = option.id;
  const top = document.createElement("span");
  top.className = "top";
  top.append(option.name);
  if (option.badge) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = option.badge;
    top.append(badge);
  }
  const detail = document.createElement("span");
  detail.className = "detail";
  detail.textContent = option.promise;
  button.append(top, detail);
  button.addEventListener("click", () => choose(option));
  options.append(button);
}

for (const key of /** @type {const} */ (["h", "g"])) {
  one(`#try-${key}`, HTMLInputElement).addEventListener("input", (event) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    state[key] = Number(event.target.value);
    // A dragged value that matches an option is that option again.
    state.option = OPTIONS.find((option) => option.h === state.h && option.g === state.g);
    record.hidden = true;
    render();
  });
}

for (const button of document.querySelectorAll("button[data-mode]")) {
  button.addEventListener("click", () => {
    const mode = button.getAttribute("data-mode") ?? "side";
    stage.dataset.mode = mode;
    for (const other of document.querySelectorAll("button[data-mode]"))
      other.setAttribute("aria-pressed", String(other === button));
    one(".wipe", HTMLElement).hidden = mode !== "overlay";
    one("#stage-title", HTMLElement).textContent = mode === "overlay" ? "Overlay" : "Side by side";
  });
}
one("#wipe", HTMLInputElement).addEventListener("input", (event) => {
  if (event.target instanceof HTMLInputElement)
    stage.style.setProperty("--wipe", `${event.target.value}%`);
});
const measure = one("#measure", HTMLButtonElement);
measure.addEventListener("click", () => {
  const on = measure.getAttribute("aria-pressed") !== "true";
  measure.setAttribute("aria-pressed", String(on));
  stage.dataset.measure = on ? "on" : "off";
});

/** @param {"sign" | "changes"} action */
function decide(action) {
  const { option } = state;
  const recommended = option?.id === "compact";
  const reason = whyText.value.trim();
  const needsReason = action === "changes" || (option !== undefined && !recommended);
  error.hidden = true;
  if (needsReason && (asking !== action || reason === "")) {
    const first = asking !== action;
    asking = action;
    render();
    if (!first) {
      error.textContent =
        action === "changes" ? "say what should change." : "say why you chose this option.";
      error.hidden = false;
    }
    whyText.focus();
    return;
  }
  const said = reason ? ` Maya wrote: “${reason}”` : "";
  record.textContent =
    action === "changes"
      ? `Recorded (simulated): Maya requested changes on “${option?.name ?? `${state.h}px`}”.${said}`
      : option === undefined
        ? `Recorded (simulated): Maya suggested ${state.h}px with ${state.g}px of space to Luis. Nothing is signed.${said}`
        : recommended
          ? `Recorded (simulated): Maya signed “${option.name}” for appearance. The agent recommended it and Maya is accountable for it.`
          : `Recorded (simulated): Maya signed “${option.name}” for appearance, against the agent’s recommendation.${said}`;
  record.hidden = false;
  asking = undefined;
  whyText.value = "";
  render();
}
signButton.addEventListener("click", () => decide("sign"));
one("#changes", HTMLButtonElement).addEventListener("click", () => decide("changes"));

render();
