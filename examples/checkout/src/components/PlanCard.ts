// PlanCard: the component under test in the Seam pilot.
// The root carries data-seam="plan-card". Each part carries data-seam-part.

export interface Plan {
  tier: string;
  name: string;
  /** Monthly price in whole US dollars. */
  price: number;
  features: string[];
}

export function isPlan(value: unknown): value is Plan {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record["tier"] === "string" &&
    typeof record["name"] === "string" &&
    typeof record["price"] === "number" &&
    Array.isArray(record["features"]) &&
    record["features"].every((feature) => typeof feature === "string")
  );
}

function part<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  name: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.dataset["seamPart"] = name;
  return element;
}

export function createPlanCard(plan: Plan): HTMLElement {
  const root = part("article", "root");
  root.dataset["seam"] = "plan-card";
  root.dataset["tier"] = plan.tier;

  const title = part("h2", "title");
  title.textContent = plan.name;

  const price = part("p", "price");
  price.textContent = `$${plan.price}`;
  const period = document.createElement("span");
  period.className = "plan-card-period";
  period.textContent = " per month";
  price.append(period);

  const features = part("ul", "features");
  for (const feature of plan.features) {
    const item = document.createElement("li");
    item.textContent = feature;
    features.append(item);
  }

  const action = part("button", "action");
  action.type = "button";
  action.textContent = `Choose ${plan.name}`;

  root.append(title, price, features, action);
  return root;
}
