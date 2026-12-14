// JSON Patch (RFC 6902), the part a contract proposal needs: add, remove, replace and test.
// The document is never changed in place.

import { isRecord, type ValidationError } from "./validation.ts";

export interface PatchOperation {
  op: "add" | "remove" | "replace" | "test";
  /** A JSON Pointer (RFC 6901). */
  path: string;
  value?: unknown;
}

export type PatchResult = { ok: true; value: unknown } | { ok: false; errors: ValidationError[] };

const OPS = ["add", "remove", "replace", "test"];

/** Checks that a value is a list of operations this module can apply. */
export function validatePatch(
  value: unknown,
): { ok: true; patch: PatchOperation[] } | { ok: false; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  if (!Array.isArray(value) || value.length === 0) {
    return {
      ok: false,
      errors: [{ code: "patch/not-a-list", pointer: "", message: "a patch is a non-empty list" }],
    };
  }
  const patch: PatchOperation[] = [];
  value.forEach((item: unknown, i) => {
    const pointer = `/${i}`;
    if (!isRecord(item) || typeof item.op !== "string" || !OPS.includes(item.op)) {
      errors.push({
        code: "patch/unknown-op",
        pointer,
        message: `an operation's op is one of ${OPS.join(", ")}`,
      });
      return;
    }
    if (typeof item.path !== "string" || (item.path !== "" && !item.path.startsWith("/"))) {
      errors.push({
        code: "patch/bad-path",
        pointer,
        message: "an operation's path is a JSON Pointer",
      });
      return;
    }
    if (item.op !== "remove" && !("value" in item)) {
      errors.push({ code: "patch/no-value", pointer, message: `${item.op} needs a value` });
      return;
    }
    const op = item.op as PatchOperation["op"];
    patch.push(
      op === "remove" ? { op, path: item.path } : { op, path: item.path, value: item.value },
    );
  });
  return errors.length > 0 ? { ok: false, errors } : { ok: true, patch };
}

const unescapeSegment = (segment: string) => segment.replaceAll("~1", "/").replaceAll("~0", "~");

/** Applies every operation in order. The first that cannot be applied stops the patch. */
export function applyPatch(document: unknown, patch: readonly PatchOperation[]): PatchResult {
  let root: unknown = structuredClone(document);

  for (const [i, operation] of patch.entries()) {
    const fail = (message: string): PatchResult => ({
      ok: false,
      errors: [{ code: "patch/cannot-apply", pointer: `/${i}`, message }],
    });
    const segments = operation.path.split("/").slice(1).map(unescapeSegment);
    const key = segments.pop();

    if (key === undefined) {
      // The whole document.
      if (operation.op === "remove") return fail("the whole document cannot be removed");
      if (operation.op === "test") {
        if (JSON.stringify(root) !== JSON.stringify(operation.value)) return fail("test failed");
      } else {
        root = structuredClone(operation.value);
      }
      continue;
    }

    let parent: unknown = root;
    for (const segment of segments) {
      if (Array.isArray(parent) && /^(0|[1-9]\d*)$/.test(segment)) parent = parent[Number(segment)];
      else if (isRecord(parent) && Object.hasOwn(parent, segment)) parent = parent[segment];
      else return fail(`nothing at ${operation.path}`);
    }

    if (Array.isArray(parent)) {
      const append = key === "-" && operation.op === "add";
      if (!append && !/^(0|[1-9]\d*)$/.test(key)) return fail(`"${key}" is not a list index`);
      const index = append ? parent.length : Number(key);
      const exists = index < parent.length;
      if (operation.op === "add") {
        if (index > parent.length) return fail(`index ${index} is past the end of the list`);
        parent.splice(index, 0, structuredClone(operation.value));
      } else if (!exists) {
        return fail(`nothing at ${operation.path}`);
      } else if (operation.op === "remove") {
        parent.splice(index, 1);
      } else if (operation.op === "replace") {
        parent[index] = structuredClone(operation.value);
      } else if (JSON.stringify(parent[index]) !== JSON.stringify(operation.value)) {
        return fail(`test failed at ${operation.path}`);
      }
    } else if (isRecord(parent)) {
      const exists = Object.hasOwn(parent, key);
      if (operation.op === "add") {
        parent[key] = structuredClone(operation.value);
      } else if (!exists) {
        return fail(`nothing at ${operation.path}`);
      } else if (operation.op === "remove") {
        delete parent[key];
      } else if (operation.op === "replace") {
        parent[key] = structuredClone(operation.value);
      } else if (JSON.stringify(parent[key]) !== JSON.stringify(operation.value)) {
        return fail(`test failed at ${operation.path}`);
      }
    } else {
      return fail(`nothing at ${operation.path}`);
    }
  }
  return { ok: true, value: root };
}
