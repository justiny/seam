// Checkout page: loads the fixture named by ?fixture= and renders one PlanCard per plan.

import { createPlanCard, isPlan, type Plan } from "./components/PlanCard.js";

const FIXTURES = ["plans", "plans-long"] as const;
type FixtureName = (typeof FIXTURES)[number];
const DEFAULT_FIXTURE: FixtureName = "plans";

function fixtureFromUrl(): FixtureName | undefined {
  const requested = new URLSearchParams(window.location.search).get("fixture");
  if (requested === null) return DEFAULT_FIXTURE;
  return FIXTURES.find((name) => name === requested);
}

async function loadPlans(fixture: FixtureName): Promise<Plan[]> {
  const response = await fetch(`/fixtures/${fixture}.json`);
  if (!response.ok) {
    throw new Error(`Fixture "${fixture}" returned ${response.status}.`);
  }
  const data: unknown = await response.json();
  if (!Array.isArray(data) || !data.every(isPlan)) {
    throw new Error(`Fixture "${fixture}" is not a list of plans.`);
  }
  return data;
}

function showError(container: HTMLElement, message: string): void {
  const paragraph = document.createElement("p");
  paragraph.className = "plans-error";
  paragraph.setAttribute("role", "alert");
  paragraph.textContent = message;
  container.replaceChildren(paragraph);
}

async function render(): Promise<void> {
  const container = document.getElementById("plans");
  if (container === null) return;

  const fixture = fixtureFromUrl();
  if (fixture === undefined) {
    showError(container, `Unknown fixture. Use one of: ${FIXTURES.join(", ")}.`);
    return;
  }

  try {
    const plans = await loadPlans(fixture);
    container.replaceChildren(...plans.map(createPlanCard));
    container.dataset["fixture"] = fixture;
  } catch (error) {
    showError(container, error instanceof Error ? error.message : "Could not load plans.");
  }
}

void render();
