import { test } from "node:test";
import assert from "node:assert/strict";
import { localDay, mobileTodos, notionLink } from "../lib/mobile-todos.js";
import manifest from "../app/manifest.js";
import { readFileSync } from "node:fs";
test("formats the calendar day in the local timezone", () => {
  assert.equal(localDay(new Date(2027, 0, 1, 0, 15)), "2027-01-01");
});
test("today matches the existing due-date priority and includes completed tasks", () => {
  const items = [
    { id: 1, due_on: "2026-12-18" },
    { id: 2, todo_date: "2026-12-18", status: "done" },
    { id: 3, due_on: "2026-12-19", todo_date: "2026-12-18" },
    { id: 4 }
  ];
  assert.deepEqual(mobileTodos(items, "2026-12-18").map(x => x.id), [1, 2]);
});
test("allows only real HTTPS Notion addresses with no embedded credentials", () => {
  assert.equal(notionLink(" https://app.notion.com/p/example "), "https://app.notion.com/p/example");
  assert.equal(notionLink("https://team.notion.site/demo"), "https://team.notion.site/demo");
  for (const value of ["http://notion.so/x", "javascript:alert(1)", "https://notion.so.attacker.test/x",
    "https://x:secret@app.notion.com/p/x", "https://app.notion.com:444/p/x", ""]) {
    assert.equal(notionLink(value), "");
  }
});
test("manifest opens the phone view and supplies valid PNG dimensions", () => {
  const data = manifest();
  assert.equal(data.start_url, "/?view=mobile");
  assert.equal(data.display, "standalone");
  for (const icon of data.icons) {
    const png = readFileSync(new URL(`../public${icon.src}`, import.meta.url));
    assert.equal(png.readUInt32BE(16), Number(icon.sizes.split("x")[0]));
    assert.equal(png.readUInt32BE(20), png.readUInt32BE(16));
  }
});
