// The binding check: does the source declare a property through the token, or through a
// literal that happens to equal it? A computed style cannot tell. Reading the stylesheet can.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Requirement, type Tokens, tokenCustomProperty, tokenNames } from "@seam/core";
import postcss from "postcss";
import type { ContractInput } from "./rendered.ts";

type BindingRequirement = Extract<Requirement, { kind: "token-binding" }>;

/** One binding result. It holds for every scenario, because it is read from source. */
export interface BindingResult {
  contract: string;
  requirement: string;
  expected: string;
  /** The token name on a pass. Otherwise `literal <value>`, `other token <name>` or `not declared`. */
  observed: string;
  outcome: "pass" | "fail";
  /** `<file>:<line>` of the declaration, the rule, or the first stylesheet. */
  evidence: string;
}

interface Declaration {
  value: string;
  file: string;
  line: number;
}

/** Selectors are compared with quotes and whitespace evened out, so the contract can use either quote. */
function normalise(selector: string): string {
  return selector.replaceAll("'", '"').replace(/\s+/g, " ").trim();
}

/**
 * Every declaration of `property` in a rule whose selector is exactly `selector`, in source
 * order across the stylesheets. Rules inside at-rules count too.
 */
function declarations(
  root: string,
  files: readonly string[],
  selector: string,
  property: string,
): { found: Declaration[]; rule: string | undefined } {
  const wanted = normalise(selector);
  const found: Declaration[] = [];
  let rule: string | undefined;
  for (const file of files) {
    const css = postcss.parse(readFileSync(resolve(root, file), "utf8"), { from: file });
    css.walkRules((node) => {
      if (!node.selectors.some((candidate) => normalise(candidate) === wanted)) return;
      rule ??= `${file}:${node.source?.start?.line ?? 1}`;
      node.walkDecls(property, (declaration) => {
        found.push({
          value: declaration.value.trim(),
          file,
          line: declaration.source?.start?.line ?? 1,
        });
      });
    });
  }
  return { found, rule };
}

/**
 * The custom property a value is, when the whole value is one `var()`. `var(--token, 16px)`
 * still goes through the token: the fallback only applies where the token is not defined at
 * all, and a compiled stylesheet often writes one.
 */
function referenced(value: string): string | undefined {
  const match = /^var\(\s*(--[A-Za-z0-9_-]+)\s*(\)|,)/.exec(value);
  if (match === null) return undefined;
  // The first var( has to close at the very end, so `var(--a, 1px) var(--b)` is not one.
  let depth = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "(") depth += 1;
    if (value[index] === ")") depth -= 1;
    if (depth === 0 && index > 3) return index === value.length - 1 ? match[1] : undefined;
  }
  return undefined;
}

/** What a declared value is, compared with the custom property the token compiles to. */
function classify(value: string, expected: string, tokens: Tokens): string | undefined {
  const property = referenced(value);
  if (property === undefined) return `literal ${value}`;
  if (property === tokenCustomProperty(expected)) return undefined;
  const other = tokenNames(tokens).find((name) => tokenCustomProperty(name) === property);
  return `other token ${other ?? property}`;
}

function check(root: string, input: ContractInput, requirement: BindingRequirement): BindingResult {
  const { contract, tokens } = input;
  const files = contract.source.styles ?? [];
  const base = { contract: contract.id, requirement: requirement.id, expected: requirement.token };
  const selector = contract.source.parts?.[requirement.part];
  const fallback = files[0] ?? contract.source.code;
  if (selector === undefined) {
    return { ...base, observed: "not declared", outcome: "fail", evidence: fallback };
  }

  const { found, rule } = declarations(root, files, selector, requirement.property);
  if (found.length === 0) {
    return { ...base, observed: "not declared", outcome: "fail", evidence: rule ?? fallback };
  }

  // Every declaration must go through the token. The first one that does not is the evidence.
  for (const declaration of found) {
    const problem = classify(declaration.value, requirement.token, tokens);
    if (problem !== undefined) {
      return {
        ...base,
        observed: problem,
        outcome: "fail",
        evidence: `${declaration.file}:${declaration.line}`,
      };
    }
  }
  const last = found[found.length - 1] ?? found[0];
  return {
    ...base,
    observed: requirement.token,
    outcome: "pass",
    evidence: last === undefined ? fallback : `${last.file}:${last.line}`,
  };
}

/** Runs every token-binding requirement against the stylesheets in the checkout at `root`. */
export function checkBindings(root: string, inputs: readonly ContractInput[]): BindingResult[] {
  return inputs.flatMap((input) =>
    input.contract.requirements.flatMap((requirement) =>
      requirement.kind === "token-binding" ? [check(root, input, requirement)] : [],
    ),
  );
}
