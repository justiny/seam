// What the browser tests share: running axe, and measuring every interactive element.

import axeCore from "axe-core";
import type { Page } from "playwright";

/** Runs axe on the whole page. Each violation is its rule id and the elements at fault. */
export async function violations(page: Page): Promise<string[]> {
  await page.evaluate(axeCore.source);
  // A string, so this file does not need a type for the object axe adds to the page.
  return page.evaluate<string[]>(
    'axe.run().then((r) => r.violations.map((v) => v.id + ": " + v.nodes.map((n) => n.html).join(" | ")))',
  );
}

export interface Target {
  what: string;
  width: number;
  height: number;
}

/** Everything a person can click, tap or focus, with its size. */
export async function targets(page: Page): Promise<Target[]> {
  return page.evaluate(() => {
    const selector = 'a[href], button, input, select, textarea, summary, [role="tab"], [tabindex]';
    return [...document.querySelectorAll<HTMLElement>(selector)]
      .filter((element) => {
        // The page region and tab panels take focus so they can be reached, but they are
        // not controls. A skip link is measured where it appears, when focused.
        if (element.tabIndex < 0 && !element.matches("a[href], button")) return false;
        if (element.matches('main, [role="tabpanel"], [role="region"]')) return false;
        return element.getClientRects().length > 0;
      })
      .map((element) => {
        if (element.classList.contains("seam-skip")) element.focus();
        const box = element.getBoundingClientRect();
        const what = `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
        return { what, width: box.width, height: box.height };
      });
  });
}

/** The targets under 44 by 44 px (INV-10). */
export async function smallTargets(page: Page): Promise<Target[]> {
  return (await targets(page)).filter((t) => t.width < 44 || t.height < 44);
}

/** Exercise both variable families and both static mono faces, including lazy loads. */
export async function loadedFaces(page: Page) {
  return page.evaluate(async () => {
    const fonts = [
      '600 24px "Space Grotesk"',
      "400 16px Inter",
      '400 12px "IBM Plex Mono"',
      '500 12px "IBM Plex Mono"',
    ];
    return Promise.all(
      fonts.map(async (font) => {
        const [face] = await document.fonts.load(font);
        return face?.status;
      }),
    );
  });
}
