// P13's exit checks, run against the real pages in a browser.

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { startServer } from "@seam/server";
import { type Browser, chromium, type Page } from "playwright";
import { loadedFaces, targets, violations } from "./browser.ts";

let server: Server;
let browser: Browser;
let base: string;

before(async () => {
  // An empty repo root: these pages need the UI files, not any data.
  const started = await startServer({ root: mkdtempSync(join(tmpdir(), "seam-ui-")), port: 0 });
  server = started.server;
  base = started.url;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

async function open(path: string, viewport = { width: 1180, height: 900 }): Promise<Page> {
  const page = await browser.newPage({ viewport });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}${path}`);
  await page.waitForFunction(() => customElements.get("seam-coverage") !== undefined);
  assert.deepEqual(errors, [], "the page threw");
  return page;
}

// Exit check: axe reports no violations on the components page.
test("axe reports no violations on the components page", async () => {
  const page = await open("/dev/components.html");
  assert.deepEqual(await violations(page), []);
  // Each tab's panel is checked too, since only one shows at a time.
  for (const name of ["Structure", "Code"]) {
    await page.getByRole("tab", { name }).click();
    assert.deepEqual(await violations(page), [], name);
  }
  await page.close();
});

test("axe reports no violations on the home page, wide or narrow", async () => {
  for (const viewport of [
    { width: 1180, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const page = await open("/", viewport);
    assert.deepEqual(await violations(page), [], `${viewport.width}px`);
    await page.close();
  }
});

// Exit check: a script confirms every interactive element is at least 44 by 44 px (INV-10).
test("every interactive element is at least 44 by 44 px", async () => {
  for (const path of ["/dev/components.html", "/"]) {
    const page = await open(path);
    const found = await targets(page);
    assert.ok(found.length >= 6, `${path}: only ${found.length} targets found`);
    const small = found.filter((t) => t.width < 44 || t.height < 44);
    assert.deepEqual(small, [], `${path}: targets under 44 by 44 px`);
    await page.close();
  }
});

test("the components page shows every element the card names", async () => {
  const page = await open("/dev/components.html");
  for (const tag of ["shell", "button", "tabs", "row", "status", "coverage", "track"]) {
    assert.ok((await page.locator(`seam-${tag}`).count()) > 0, `no seam-${tag}`);
  }
  const states = await page
    .locator("section[aria-labelledby=statuses] seam-status")
    .evaluateAll((all) => all.map((status) => status.getAttribute("state")));
  assert.deepEqual(states, [
    "open",
    "change-pending",
    "verified",
    "excepted",
    "dismissed",
    "needs-person",
    "pass",
    "fail",
    "not-checked",
    "pending",
    "signed",
    "skipped",
  ]);
  await page.close();
});

/** The outline drawn on whatever has focus. */
const focusRing = (page: Page) =>
  page.evaluate(() => {
    const style = getComputedStyle(document.activeElement ?? document.body);
    return `${style.outlineStyle} ${style.outlineWidth}`;
  });

const focused = (page: Page) =>
  page.evaluate(() => (document.activeElement?.textContent ?? "").trim());

// Exit check: tabs and buttons work by keyboard alone, with a visible focus ring.
test("buttons work by keyboard alone, with a visible focus ring", async () => {
  const page = await open("/dev/components.html");
  await page.locator("#buttons").evaluate((heading) => {
    (heading as HTMLElement).tabIndex = -1;
    (heading as HTMLElement).focus();
  });
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "Keep design");
  assert.equal(await focusRing(page), "solid 2px");
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#clicked").textContent(), "button-secondary");

  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "Use agent's fix");
  assert.equal(await focusRing(page), "solid 2px");
  await page.keyboard.press("Space");
  assert.equal(await page.locator("#clicked").textContent(), "button-primary");

  // A disabled button can be reached and read, but pressing it does nothing.
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "Sign (not your group)");
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-disabled")),
    "true",
  );
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#clicked").textContent(), "button-primary");

  // A button with an href is a real link.
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), "A");
  assert.equal(await focusRing(page), "solid 2px");
  await page.close();
});

test("tabs work by keyboard alone, with a visible focus ring", async () => {
  const page = await open("/dev/components.html");
  const selected = () =>
    page
      .locator("#lenses [role=tab][aria-selected=true]")
      .evaluateAll((tabs) => tabs.map((tab) => tab.textContent));
  const shown = () =>
    page
      .locator("#lenses [role=tabpanel]:not([hidden])")
      .evaluateAll((panels) => panels.map((panel) => (panel.textContent ?? "").trim()));
  assert.deepEqual(await selected(), ["Canvas"]);
  assert.deepEqual(await shown(), ["The component as a scenario draws it."]);

  // Tab reaches the selected tab, and only that one.
  await page.locator("#button-short button").focus();
  for (const label of ["All findings", "Seam on GitHub"]) {
    await page.keyboard.press("Tab");
    assert.equal(await focused(page), label);
    assert.equal(await focusRing(page), "solid 2px");
  }
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "Canvas");
  assert.equal(await focusRing(page), "solid 2px");

  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await selected(), ["Structure"]);
  assert.equal(await focused(page), "Structure");
  assert.deepEqual(await shown(), ["Parts, mapped to requirements and tokens."]);
  assert.equal(await focusRing(page), "solid 2px");

  await page.keyboard.press("End");
  assert.deepEqual(await selected(), ["Code"]);
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await selected(), ["Canvas"], "the arrow keys wrap");
  await page.keyboard.press("ArrowLeft");
  assert.deepEqual(await selected(), ["Code"]);
  await page.keyboard.press("Home");
  assert.deepEqual(await selected(), ["Canvas"]);

  // Tab leaves the list for the panel, not for the next tab.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "tabpanel");
  assert.equal(await focused(page), "Parts, mapped to requirements and tokens.");
  await page.close();
});

test("the top bar marks the current screen, and the skip link is the first stop", async () => {
  const page = await open("/dev/components.html");
  assert.equal(await page.locator('nav a[aria-current="page"]').textContent(), "Components");
  assert.equal(await page.locator("nav a[aria-current]").count(), 1);
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "Skip to content");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "seam-main");
  await page.close();
});

test("coverage prints checked, not checked, the build and the scan time", async () => {
  const page = await open("/dev/components.html");
  const bar = page.locator("#coverage-bar");
  assert.equal(
    await bar.textContent(),
    "6 scenarios checked · 2 not checked · build 4f2c1a0 · 4 min ago",
  );
  assert.equal(await bar.locator("time").getAttribute("datetime"), "2026-12-14T04:11:00.000Z");
  // With no scan it says so. It never reads as a clean result.
  assert.equal(
    await page.locator("#coverage-empty").textContent(),
    "No scan yet · nothing has been checked",
  );
  await page.close();
});

test("coverage fills itself from an API response's envelope", async () => {
  const page = await open("/");
  // The test server's repo has no index, so the envelope carries no scan.
  await page.waitForFunction(() =>
    document.querySelector("seam-coverage")?.textContent?.startsWith("No scan yet"),
  );
  const text = await page.locator("seam-coverage").evaluate((element) => {
    (element as HTMLElement & { show(envelope: unknown): void }).show({
      latestScan: { run: "r", build: "abcdef0123", time: new Date().toISOString() },
      coverage: { checked: ["a"], notChecked: [{ scenario: "b", reason: "x" }] },
    });
    return element.textContent;
  });
  assert.equal(text, "1 scenario checked · 1 not checked · build abcdef0 · just now");
  await page.close();
});

test("orange is used for needs-a-person and nothing else", async () => {
  const page = await open("/dev/components.html");
  const orange = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--seam-color-needs-person)";
    document.body.append(probe);
    const needsPerson = getComputedStyle(probe).color;
    probe.remove();
    return [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((element) => {
        const style = getComputedStyle(element);
        return [style.color, style.backgroundColor, style.borderTopColor].includes(needsPerson);
      })
      .map(
        (element) =>
          element.closest("seam-status")?.getAttribute("state") ??
          element.closest(".seam-track-bar [data-state]")?.getAttribute("data-state") ??
          element.tagName,
      );
  });
  assert.ok(orange.length > 0);
  assert.deepEqual([...new Set(orange)], ["needs-person"]);
  await page.close();
});

test("the demo carries the same brand mark, and reduced motion shows it finished", async () => {
  const mark = /<svg class="seam-mark"[\s\S]*?<\/svg>/;
  const [app, demo] = ["../public/elements.js", "../demo/index.html"].map(
    (file) => readFileSync(new URL(file, import.meta.url), "utf8").match(mark)?.[0],
  );
  assert.ok(app);
  assert.equal(demo, app);
  const page = await open("/");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const running = await page
    .locator(".seam-mark")
    .evaluate((svg) => svg.getAnimations({ subtree: true }).length);
  assert.equal(running, 0);
  await page.close();
});

test("every page points at the favicon, and the server sends it as an SVG", async () => {
  const dir = new URL("../public/", import.meta.url);
  const pages = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((file) =>
    file.endsWith(".html"),
  );
  assert.ok(pages.length > 1);
  for (const file of pages) {
    const href = readFileSync(new URL(file, dir), "utf8").match(/<link rel="icon" href="([^"]+)"/);
    assert.ok(href?.[1], file);
    const icon = await fetch(new URL(href[1], `${base}/${file}`));
    assert.equal(icon.status, 200, file);
    assert.equal(icon.headers.get("content-type"), "image/svg+xml", file);
  }
});

test("the top bar and breadcrumb share the configured project or a neutral fallback", async (t) => {
  const previous = process.env.SEAM_PROJECT_NAME;
  t.after(() => {
    if (previous === undefined) delete process.env.SEAM_PROJECT_NAME;
    else process.env.SEAM_PROJECT_NAME = previous;
  });
  delete process.env.SEAM_PROJECT_NAME;
  const page = await open("/");
  assert.equal(await page.locator("[data-breadcrumb]").textContent(), "Local project / Overview");
  // The label alone: a count may sit beside it once the queue is known.
  assert.deepEqual(await page.locator(".seam-nav a > span:first-child").allTextContents(), [
    "Overview",
    "Findings",
    "Reviews",
    "Components",
    "History",
  ]);
  process.env.SEAM_PROJECT_NAME = "Billing";
  await page.reload();
  await page.getByText("Billing / Overview").waitFor();
  assert.equal(await page.locator(".seam-nav-name span").textContent(), "Billing");
  await page.close();
});

test("dark theme uses local display, body and mono faces from a nested route", async () => {
  const page = await browser.newPage();
  const requests: string[] = [];
  page.on("request", (req) => requests.push(req.url()));
  await page.goto(`${base}/dev/components.html`);
  assert.deepEqual(await loadedFaces(page), Array(4).fill("loaded"));
  assert.ok(requests.every((url) => url.startsWith(`${base}/`)));
  assert.equal(requests.filter((url) => url.endsWith(".woff2")).length, 4);
  const type = await page.evaluate(() =>
    ["h1", "body", "[data-breadcrumb]"].map((selector) => {
      const el = document.querySelector(selector);
      return el && getComputedStyle(el).fontFamily.split(",")[0]?.replaceAll('"', "");
    }),
  );
  assert.deepEqual(type, ["Space Grotesk", "Inter", "IBM Plex Mono"]);
  await page.close();
});

// WCAG relative luminance for the sRGB hex tokens. Compare before rounding.
function luminance(hex: string) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const channel = (start: number) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

test("all text roles clear 4.5:1 on every dark surface and field edges clear 3:1", async () => {
  const page = await open("/dev/components.html");
  const colors = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return Object.fromEntries(
      Array.from(style)
        .filter((key) => key.startsWith("--seam-color-"))
        .map((key) => [key.slice("--seam-color-".length), style.getPropertyValue(key).trim()]),
    );
  });
  const check = (foreground: string, background: string, min = 4.5) => {
    const fg = luminance(colors[foreground] ?? ""),
      bg = luminance(colors[background] ?? "");
    const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    assert.ok(ratio >= min, `${foreground} on ${background}: ${ratio} below ${min}`);
  };
  assert.equal(
    await page.locator("body").evaluate((node) => getComputedStyle(node).colorScheme),
    "dark",
  );
  for (const surface of ["surface", "surface-sunken", "surface-selected"]) {
    for (const role of [
      "text",
      "text-soft",
      "text-muted",
      "appearance",
      "behavior",
      "accessibility",
      "needs-person",
      "pass",
    ])
      check(role, surface);
    check("border-input", surface, 3);
  }
  check("on-inverse", "inverse");
  check("on-inverse", "text-soft");
  await page.close();
});

test("the shared frame reflows without hiding destinations or shrinking targets", async () => {
  const page = await open("/dev/components.html");
  for (const width of [1360, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.equal(await page.locator("nav a:visible").count(), 5);
    assert.deepEqual(
      (await targets(page)).filter((t) => t.width < 44 || t.height < 44),
      [],
    );
    assert.deepEqual(await violations(page), [], String(width));
  }
  await page.close();
});

test("team counts distinguish confirmed zero from an unavailable queue and preserve focus", async () => {
  const page = await browser.newPage();
  let online = true;
  await page.route("**/api/findings", (route) =>
    route.fulfill({
      json: {
        latestScan: { run: "scan" },
        data: {
          github: { status: online ? "ok" : "offline" },
          findings: [{ state: "open" }, { state: "verified" }],
        },
      },
    }),
  );
  await page.route("**/api/pulls", (route) =>
    route.fulfill({
      json: {
        data: { github: { status: online ? "ok" : "offline" }, pulls: [] },
      },
    }),
  );
  await page.goto(`${base}/ledger.html`, { waitUntil: "networkidle" });
  const counts = page.locator(".seam-nav-count");
  assert.deepEqual(await counts.allTextContents(), ["1", "0"]);
  const review = page.locator('nav a[href="/contract.html"]');
  await review.focus();
  await page.locator("seam-shell").evaluate((shell) => shell.setAttribute("review-count", "3"));
  assert.equal(await review.evaluate((link) => link === document.activeElement), true);
  assert.deepEqual(await counts.allTextContents(), ["1", "3"]);
  online = false;
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await counts.count(), 0);
  assert.equal(await page.locator("nav a").count(), 5);
  await page.close();
});

test("a check distribution never treats missing or invalid evidence as a pass", async () => {
  const page = await open("/dev/components.html");
  const track = page.locator("seam-track").first();
  assert.equal(await track.textContent(), "13 passed · 2 need a person · 1 excepted");
  assert.equal(await track.locator('[aria-hidden="true"] > span').count(), 3);
  for (const value of ["-1", "1.5", ""]) {
    await track.evaluate((el, v) => el.setAttribute("fail", v), value);
    assert.equal(await track.textContent(), "Check results unavailable");
  }
  await track.evaluate((el) => {
    for (const attr of ["pass", "needs-person", "excepted", "fail"]) el.setAttribute(attr, "0");
  });
  assert.equal(await track.textContent(), "No checks recorded");
  await track.evaluate((el) => el.removeAttribute("excepted"));
  assert.equal(await track.textContent(), "Check results unavailable");
  await page.close();
});

test("status shapes distinguish a decision, a wait and a confirmed result", async () => {
  const page = await open("/dev/components.html");
  for (const [state, radius, border] of [
    ["needs-person", "0px", "solid"],
    ["pending", "0px", "dashed"],
    ["change-pending", "0px", "dashed"],
    ["verified", "50%", "solid"],
  ]) {
    const mark = page.locator(`#statuses ~ div seam-status[state="${state}"] .seam-status-mark`);
    assert.deepEqual(
      await mark.evaluate((node) => {
        const style = getComputedStyle(node);
        return [style.borderRadius, style.borderStyle];
      }),
      [radius, border],
      state,
    );
  }
  await page.close();
});
