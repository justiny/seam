// Rendered checks: open each scenario in Chromium and measure what the browser draws.
// Scripts produce these observations. No model is involved (INV-4).

import {
  type Contract,
  type NotChecked,
  type Observation,
  type Requirement,
  resolveToken,
  type Scenario,
  scenarioUrl,
  type Tokens,
} from "@seam/core";
import axeCore from "axe-core";
import { type Browser, type CDPSession, chromium, type Locator, type Page } from "playwright";

declare global {
  // axe-core defines this in the page once its source has been evaluated there.
  var axe: { run(context: Element): Promise<{ violations: { id: string }[] }> };
}

/** A contract with the tokens file it names, already loaded. */
export interface ContractInput {
  contract: Contract;
  tokens: Tokens;
}

/** A screenshot or other file a run produced. `name` is what an observation's `evidence` holds. */
export interface Artifact {
  name: string;
  data: Buffer;
}

export interface RenderRequest {
  /** Base URL of the build to scan. */
  target: string;
  scenarios: readonly Scenario[];
  contracts: readonly ContractInput[];
}

export interface RenderResult {
  checked: string[];
  notChecked: NotChecked[];
  observations: Observation[];
  artifacts: Artifact[];
}

export type Render = (request: RenderRequest) => Promise<RenderResult>;

const LOAD_TIMEOUT_MS = 15_000;
const LOCATE_TIMEOUT_MS = 5_000;

/** The assertion kinds measured from layout and style. */
type MeasuredRequirement = Extract<
  Requirement,
  { kind: "style-equals-token" | "min-size" | "max-count" | "largest-text" }
>;

type NameRequirement = Extract<Requirement, { kind: "accessible-name" }>;

function isMeasured(requirement: Requirement): requirement is MeasuredRequirement {
  return (
    requirement.kind === "style-equals-token" ||
    requirement.kind === "min-size" ||
    requirement.kind === "max-count" ||
    requirement.kind === "largest-text"
  );
}

function viewport(scenario: Scenario): { width: number; height: number } {
  const [width, height] = scenario.viewport.split("x").map(Number);
  if (width === undefined || height === undefined) {
    throw new Error(`viewport "${scenario.viewport}" is not <width>x<height>`);
  }
  return { width, height };
}

/** Prints a CSS pixel measure without float noise: 44, 271.5. */
function px(value: number): string {
  return String(Number(value.toFixed(2)));
}

/** What the page reports for one requirement. Plain data, so it crosses from the browser. */
type Measurement =
  | { missing: string }
  | { kind: "style"; observed: string; expected: string | null }
  | { kind: "size"; width: number; height: number }
  | { kind: "count"; count: number }
  | { kind: "text"; part: number; others: { part: string; size: number }[] };

/**
 * Runs inside the page, on the component root. It only reads, apart from one hidden probe
 * element that is added and removed to learn how the browser writes the expected value.
 */
function measureInPage(
  root: Element,
  input: {
    requirement: MeasuredRequirement;
    expectedValue: string | null;
    selectors: Record<string, string>;
  },
): Measurement {
  // A part is marked with data-seam-part. In code nobody has marked, it is found by the
  // selector the contract gives it, and "root" is the element the scenario's locator found.
  const find = (name: string): Element | null => {
    if (root.getAttribute("data-seam-part") === name) return root;
    const marked = root.querySelector(`[data-seam-part="${name}"]`);
    if (marked !== null) return marked;
    const selector = input.selectors[name];
    if (selector !== undefined) {
      try {
        if (root.matches(selector)) return root;
        const found = root.querySelector(selector);
        if (found !== null) return found;
      } catch {
        // Not a selector this browser can use on an element. The part stays unfound.
      }
    }
    return name === "root" ? root : null;
  };

  const { requirement, expectedValue } = input;
  const part = find(requirement.part);
  if (part === null) return { missing: requirement.part };

  if (requirement.kind === "style-equals-token") {
    const observed = getComputedStyle(part).getPropertyValue(requirement.property).trim();
    let expected: string | null = null;
    if (expectedValue !== null) {
      // The same value, as this browser computes it: "#fff" becomes "rgb(255, 255, 255)".
      const probe = document.createElement("div");
      probe.style.display = "none";
      probe.style.setProperty(requirement.property, expectedValue);
      if (probe.style.getPropertyValue(requirement.property) !== "") {
        (part.parentElement ?? document.body).append(probe);
        expected = getComputedStyle(probe).getPropertyValue(requirement.property).trim();
        probe.remove();
      }
    }
    return { kind: "style", observed, expected };
  }

  if (requirement.kind === "min-size") {
    const box = part.getBoundingClientRect();
    return { kind: "size", width: box.width, height: box.height };
  }

  if (requirement.kind === "max-count") {
    return { kind: "count", count: part.querySelectorAll(requirement.selector).length };
  }

  const fontSize = (element: Element) => Number.parseFloat(getComputedStyle(element).fontSize);
  const others: { part: string; size: number }[] = [];
  for (const name of requirement.than) {
    const other = find(name);
    if (other === null) return { missing: name };
    others.push({ part: name, size: fontSize(other) });
  }
  return { kind: "text", part: fontSize(part), others };
}

type Verdict = Pick<Observation, "expected" | "observed" | "outcome">;

function judge(
  requirement: MeasuredRequirement,
  measurement: Measurement,
  tokenValue: string | null,
): Verdict {
  if ("missing" in measurement) {
    return {
      expected: `part "${measurement.missing}"`,
      observed: `part "${measurement.missing}" not found`,
      outcome: "fail",
    };
  }
  if (measurement.kind === "style" && requirement.kind === "style-equals-token") {
    if (tokenValue === null) {
      return {
        expected: `token ${requirement.token}`,
        observed: `token ${requirement.token} does not resolve`,
        outcome: "fail",
      };
    }
    const expected = measurement.expected ?? tokenValue;
    return {
      expected,
      observed: measurement.observed,
      outcome: measurement.observed === expected ? "pass" : "fail",
    };
  }
  if (measurement.kind === "size" && requirement.kind === "min-size") {
    const { width, height } = measurement;
    return {
      expected: `>= ${px(requirement.width)}x${px(requirement.height)}`,
      observed: `${px(width)}x${px(height)}`,
      outcome: width >= requirement.width && height >= requirement.height ? "pass" : "fail",
    };
  }
  if (measurement.kind === "count" && requirement.kind === "max-count") {
    return {
      expected: `<= ${requirement.max}`,
      observed: String(measurement.count),
      outcome: measurement.count <= requirement.max ? "pass" : "fail",
    };
  }
  if (measurement.kind === "text" && requirement.kind === "largest-text") {
    const others = measurement.others.map((other) => `${other.part} ${px(other.size)}px`);
    return {
      expected: `${requirement.part} larger than ${requirement.than.join(", ")}`,
      observed: `${requirement.part} ${px(measurement.part)}px; ${others.join(", ")}`,
      outcome: measurement.others.every((other) => measurement.part > other.size) ? "pass" : "fail",
    };
  }
  throw new Error(`measurement does not match requirement kind ${requirement.kind}`);
}

/**
 * Reads a part's accessible name from Chromium's accessibility tree, the same tree a screen
 * reader is given. Returns undefined when the part is not on the page.
 */
async function accessibleName(
  cdp: CDPSession,
  scenario: Scenario,
  part: string,
  selector: string | undefined,
): Promise<string | undefined> {
  // The same order as the measured checks: the mark, then the contract's selector, then root.
  const expression = `(() => {
    const root = document.querySelector(${JSON.stringify(scenario.locator)});
    if (root === null) return null;
    if (root.getAttribute("data-seam-part") === ${JSON.stringify(part)}) return root;
    const marked = root.querySelector(${JSON.stringify(`[data-seam-part="${part}"]`)});
    if (marked !== null) return marked;
    const selector = ${JSON.stringify(selector ?? null)};
    if (selector !== null) {
      try {
        if (root.matches(selector)) return root;
        const found = root.querySelector(selector);
        if (found !== null) return found;
      } catch {}
    }
    return ${JSON.stringify(part)} === "root" ? root : null;
  })()`;
  const { result } = await cdp.send("Runtime.evaluate", { expression });
  if (result.objectId === undefined) return undefined;
  const { nodes } = await cdp.send("Accessibility.getPartialAXTree", {
    objectId: result.objectId,
    fetchRelatives: false,
  });
  const [node] = nodes;
  if (node === undefined || node.ignored) return "";
  const name: unknown = node.name?.value;
  return typeof name === "string" ? name : "";
}

function judgeName(requirement: NameRequirement, name: string | undefined): Verdict {
  if (name === undefined) {
    return {
      expected: `part "${requirement.part}"`,
      observed: `part "${requirement.part}" not found`,
      outcome: "fail",
    };
  }
  return {
    expected: `name matches /${requirement.pattern}/`,
    observed: name === "" ? "no accessible name" : `"${name}"`,
    outcome: new RegExp(requirement.pattern).test(name) ? "pass" : "fail",
  };
}

/** Runs axe-core on the component root and returns the ids of the rules it violates, sorted. */
async function axeViolations(
  page: Page,
  root: Locator,
  loaded: { axe: boolean },
): Promise<string[]> {
  if (!loaded.axe) {
    await page.evaluate(axeCore.source);
    loaded.axe = true;
  }
  const ids = await root.evaluate(async (element) => {
    const results = await globalThis.axe.run(element);
    return results.violations.map((violation) => violation.id);
  });
  return ids.sort();
}

/** Opens the scenario and returns its component root, or the reason it could not be checked. */
async function locate(page: Page, target: string, scenario: Scenario): Promise<Locator | string> {
  const url = scenarioUrl(target, scenario);
  try {
    const response = await page.goto(url, { waitUntil: "load", timeout: LOAD_TIMEOUT_MS });
    if (response === null || !response.ok()) {
      return `cannot load ${url}: HTTP ${response?.status() ?? "no response"}`;
    }
  } catch (error) {
    const reason = error instanceof Error ? (error.message.split("\n")[0] ?? "") : "unknown error";
    return `cannot load ${url}: ${reason}`;
  }

  const root = page.locator(scenario.locator);
  try {
    await root.first().waitFor({ state: "attached", timeout: LOCATE_TIMEOUT_MS });
  } catch {
    return `locator ${scenario.locator} matched nothing within ${LOCATE_TIMEOUT_MS / 1000}s`;
  }
  const count = await root.count();
  if (count !== 1) {
    return `locator ${scenario.locator} matched ${count} elements; it must match exactly one`;
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return root;
}

async function checkScenario(
  browser: Browser,
  request: RenderRequest,
  scenario: Scenario,
  result: RenderResult,
): Promise<void> {
  // Only the default state is established by navigation today.
  if (scenario.state !== "default") {
    result.notChecked.push({
      scenario: scenario.id,
      reason: `unsupported scenario state: ${scenario.state}`,
    });
    return;
  }
  const context = await browser.newContext({
    viewport: viewport(scenario),
    deviceScaleFactor: 1,
    colorScheme: scenario.theme,
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    const root = await locate(page, request.target, scenario);
    if (typeof root === "string") {
      result.notChecked.push({ scenario: scenario.id, reason: root });
      return;
    }
    result.checked.push(scenario.id);

    const cdp = await context.newCDPSession(page);
    const loaded = { axe: false };

    for (const { contract, tokens } of request.contracts) {
      if (!contract.scenarios.includes(scenario.id)) continue;
      const selectors = contract.source.parts ?? {};
      for (const requirement of contract.requirements) {
        let verdict: Verdict;
        // What to photograph when the requirement fails: its part, or the whole component.
        let part = "root";

        if (isMeasured(requirement)) {
          const tokenValue =
            requirement.kind === "style-equals-token"
              ? (resolveToken(tokens, requirement.token)?.value ?? null)
              : null;
          const measurement = await root.evaluate(measureInPage, {
            requirement,
            expectedValue: tokenValue,
            selectors,
          });
          verdict = judge(requirement, measurement, tokenValue);
          if (!("missing" in measurement)) part = requirement.part;
        } else if (requirement.kind === "accessible-name") {
          const name = await accessibleName(
            cdp,
            scenario,
            requirement.part,
            selectors[requirement.part],
          );
          verdict = judgeName(requirement, name);
          if (name !== undefined) part = requirement.part;
        } else if (requirement.kind === "axe") {
          const violations = await axeViolations(page, root, loaded);
          verdict = {
            expected: "no axe violations",
            observed: violations.length === 0 ? "no axe violations" : violations.join(", "),
            outcome: violations.length === 0 ? "pass" : "fail",
          };
        } else {
          // token-binding and manual are read from files, not from the page.
          continue;
        }

        const observation: Observation = {
          contract: contract.id,
          requirement: requirement.id,
          scenario: scenario.id,
          check: requirement.kind,
          ...verdict,
        };
        if (verdict.outcome === "fail") {
          const marked = root.locator(`[data-seam-part="${part}"]`).first();
          const selected = root.locator(selectors[part] ?? ":not(*)").first();
          const name = `${contract.id}--${requirement.id}--${scenario.id}.png`;
          const shot =
            part === "root"
              ? root
              : (await marked.count()) > 0
                ? marked
                : (await selected.count().catch(() => 0)) > 0
                  ? selected
                  : root;
          result.artifacts.push({ name, data: await shot.screenshot({ animations: "disabled" }) });
          observation.evidence = name;
        }
        result.observations.push(observation);
      }
    }
  } finally {
    await context.close();
  }
}

/** Checks every scenario in Chromium, one after another, in the order given. */
export const renderScenarios: Render = async (request) => {
  const result: RenderResult = { checked: [], notChecked: [], observations: [], artifacts: [] };
  const browser = await chromium.launch();
  try {
    for (const scenario of request.scenarios) {
      await checkScenario(browser, request, scenario, result);
    }
  } finally {
    await browser.close();
  }
  return result;
};

export { scenarioUrl };
