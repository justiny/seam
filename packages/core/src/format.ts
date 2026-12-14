// Writes a signed JSON file the way the repo's files are already written: two-space indent,
// objects one key per line, and a list of plain values on one line when it fits.

const WIDTH = 100;

function write(value: unknown, indent: string, prefix: number): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const plain = value.every((item) => item === null || typeof item !== "object");
    if (plain) {
      const line = `[${value.map((item) => JSON.stringify(item)).join(", ")}]`;
      // One more column for the comma that may follow.
      if (prefix + line.length + 1 <= WIDTH) return line;
    }
    const inner = `${indent}  `;
    return `[\n${value.map((item) => `${inner}${write(item, inner, inner.length)}`).join(",\n")}\n${indent}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value);
    if (entries.length === 0) return "{}";
    const inner = `${indent}  `;
    return `{\n${entries
      .map(([key, item]) => {
        const start = `${inner}${JSON.stringify(key)}: `;
        return `${start}${write(item, inner, start.length)}`;
      })
      .join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
}

/** The text of a signed JSON file, ending in a newline. */
export function formatSigned(value: unknown): string {
  return `${write(value, "", 0)}\n`;
}
