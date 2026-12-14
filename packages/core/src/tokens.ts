// Token lookup. Seam reads the product's tokens file and keeps no copy.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ValidationError } from "./validation.ts";

/** Nested groups with string values at the leaves: `{ "space": { "6": "24px" } }`. */
type TokenTree = { [key: string]: string | TokenTree };

export interface Tokens {
  /** A hash of the tokens file's bytes. It changes whenever the file does. */
  revision: string;
  tree: TokenTree;
}

export interface ResolvedToken {
  value: string;
  revision: string;
}

export type TokensResult = { ok: true; tokens: Tokens } | { ok: false; errors: ValidationError[] };

function isTokenTree(value: unknown): value is TokenTree {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((item) => typeof item === "string" || isTokenTree(item));
}

function fail(code: string, message: string): TokensResult {
  return { ok: false, errors: [{ code, pointer: "", message }] };
}

/** Reads a tokens file and hashes it. */
export function loadTokens(path: string): TokensResult {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    return fail("tokens/unreadable", error instanceof Error ? error.message : "unknown error");
  }
  let tree: unknown;
  try {
    tree = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    return fail("tokens/invalid-json", error instanceof Error ? error.message : "unknown error");
  }
  if (!isTokenTree(tree)) {
    return fail("tokens/invalid-shape", "tokens must be nested objects with string values");
  }
  const revision = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
  return { ok: true, tokens: { revision, tree } };
}

/**
 * Resolves a dotted token name such as `space.6` to its value and the tokens revision.
 * Returns undefined when the name is missing or names a group.
 */
export function resolveToken(tokens: Tokens, name: string): ResolvedToken | undefined {
  let node: string | TokenTree | undefined = tokens.tree;
  for (const segment of name.split(".")) {
    if (typeof node !== "object" || !Object.hasOwn(node, segment)) return undefined;
    node = node[segment];
  }
  return typeof node === "string" ? { value: node, revision: tokens.revision } : undefined;
}

/** The CSS custom property a token compiles to: `space.6` becomes `--space-6`. */
export function tokenCustomProperty(name: string): string {
  return `--${name.split(".").join("-")}`;
}

/** Every token name in the file, as dotted paths. */
export function tokenNames(tokens: Tokens): string[] {
  const walk = (tree: TokenTree, path: string[]): string[] =>
    Object.entries(tree).flatMap(([key, value]) =>
      typeof value === "string" ? [[...path, key].join(".")] : walk(value, [...path, key]),
    );
  return walk(tokens.tree, []);
}
