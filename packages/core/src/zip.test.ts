import assert from "node:assert/strict";
import { test } from "node:test";
import { zipOf } from "./fixtures/zip-of.ts";
import { zipEntries } from "./zip.ts";

test("a zip's stored and deflated files are read back by name", () => {
  const entries = zipEntries(
    zipOf([
      { name: "run.json", text: '{"run":"r"}' },
      { name: "run/shot.png", text: "not really a picture", store: true },
    ]),
  );
  assert.deepEqual(
    entries.map((entry) => [entry.name, entry.read().toString("utf8")]),
    [
      ["run.json", '{"run":"r"}'],
      ["run/shot.png", "not really a picture"],
    ],
  );
});

test("bytes that are not a zip, or a zip that lies about itself, are refused", () => {
  assert.throws(() => zipEntries(Buffer.from("hello")), /not a zip archive/);
  assert.throws(() => zipEntries(Buffer.alloc(64)), /not a zip archive/);

  const cut = zipOf([{ name: "a.json", text: "{}" }]);
  // The directory points past the end of the file.
  cut.writeUInt32LE(9999, cut.length - 22 + 16);
  assert.throws(() => zipEntries(cut), /damaged zip directory/);

  const huge = zipOf([{ name: "a.json", text: "{}" }]);
  const record = huge.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  huge.writeUInt32LE(0x7fffffff, record + 24);
  assert.throws(() => zipEntries(huge)[0]?.read(), /too large/);
});
