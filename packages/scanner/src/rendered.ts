// Rendered checks: open each scenario in Chromium and measure what the browser draws.
// Scripts produce these observations. No model is involved (INV-4).

import {
  type Contract,
  type NotChecked,
  type Observation,
  type Requirement,
  resolveToken,
  type Scenario,
  type Tokens,
} from "@seam/core";
import { type Browser, chromium, type Locator, type Page } from "playwright";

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

/** The assertion kinds this file checks. The others belong to P6 and P7. */
type RenderedRequirement = Extract<
  Requirement,
  { kind: "style-equals-token" | "min-size" | "max-count" | "largest-text" }
>;

function isRendered(requirement: Requirement): requirement is RenderedRequirement {
  return (
    requirement.kind === "style-equals-token" ||
    requirement.kind === "min-size" ||
    requirement.kind === "max-count" ||
    requirement.kind === "largest-text"
  );
}

/** `target + route + ?fixture=<name>`. */
export function scenarioUrl(target: string, scenario: Scenario): string {
  const url = new URL(`${target.replace(/\/+$/, "")}${scenario.route}`);
  url.searchParams.set("fixture", scenario.fixture);
  return url.href;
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
  input: { requirement: RenderedRequirement; expectedValue: string | null },
): Measurement {
  const find = (name: string): Element | null =>
    root.getAttribute("data-seam-part") === name
      ? root
      : root.querySelector(`[data-seam-part="${name}"]`);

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
  requirement: RenderedRequirement,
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

    for (const { contract, tokens } of request.contracts) {
      if (!contract.scenarios.includes(scenario.id)) continue;
      for (const requirement of contract.requirements) {
        if (!isRendered(requirement)) continue;

        const tokenValue =
          requirement.kind === "style-equals-token"
            ? (resolveToken(tokens, requirement.token)?.value ?? null)
            : null;
        const measurement = await root.evaluate(measureInPage, {
          requirement,
          expectedValue: tokenValue,
        });
        const verdict = judge(requirement, measurement, tokenValue);
        const observation: Observation = {
          contract: contract.id,
          requirement: requirement.id,
          scenario: scenario.id,
          check: requirement.kind,
          ...verdict,
        };

        if (verdict.outcome === "fail") {
          const part =
            "missing" in measurement
              ? root
              : requirement.part === "root"
                ? root
                : root.locator(`[data-seam-part="${requirement.part}"]`).first();
          const name = `${contract.id}--${requirement.id}--${scenario.id}.png`;
          const shot = (await part.count()) > 0 ? part : root;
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
