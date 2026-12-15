// A separate entry point with no API client. Reviews live only in this document.
/** @param {string} selector */
function element(selector) {
  const node = document.querySelector(selector);
  if (!(node instanceof HTMLElement)) throw new Error("Missing demo element");
  return node;
}
const main = element("main");
const trail = element("#trail");
const layouts = new Map([
  ["components", [40, 20, "Observed layout"]],
  ["components/signed", [44, 20, "Restore the agreement"]],
  ["components/proposed", [48, 20, "Raise the minimum"]],
  ["components/compact", [48, 12, "Recover 8px of space"]],
]);
const links = document.querySelectorAll("nav a, [data-options] a");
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
function render() {
  const route = location.hash.slice(1);
  const path = Array.from(links).some((a) => a.getAttribute("href") === `#${route}`)
    ? route
    : "overview";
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
  if (screen === "research") {
    const agent = path === "research";
    element("#contrast").textContent = agent ? "Adding the summary" : "Adding the worksheet";
    element("#outcome").textContent = agent
      ? "One more item recalled together out of five, with four fewer person-minutes."
      : "One more item recalled together out of five, with two more person-minutes.";
    element("#caution").textContent = agent
      ? "Two of six pairs reported difficulty challenging the decision with the summary, compared with one using only the worksheet. Investigate before expanding use."
      : "One of six pairs reported difficulty challenging the decision in each condition. Ask which prompt made the extra time worthwhile.";
  }
  document.title = `${element("[data-screen]:not([hidden]) h1").textContent} · Seam demo`;
  if (current !== screen && (current || route)) {
    main.focus({ preventScroll: true });
    element("[data-screen]:not([hidden])").scrollIntoView();
  }
  current = screen ?? "overview";
}
function update() {
  for (const label of document.querySelectorAll("[data-state]")) {
    label.textContent = trail.childElementCount
      ? "Reviewed in this demo · Waiting for follow-up"
      : "Needs your review";
    label.classList.toggle("attention", !trail.childElementCount);
  }
}
/** @param {string} decision */
function review(decision) {
  const event = document.createElement("li");
  event.textContent = `Maya · ${decision}`;
  trail.append(event);
  update();
  location.hash = "history";
}
element("#approve").onclick = () => review("Supported a larger tap target on d203f18.");
element("#challenge").onclick = () =>
  review("Requested a revised layout on d203f18 to keep the renewal price visible.");
element("#reset").onclick = () => {
  trail.replaceChildren();
  element("details").removeAttribute("open");
  update();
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
render();
