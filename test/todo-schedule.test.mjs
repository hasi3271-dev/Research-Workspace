import { test } from "node:test";
import assert from "node:assert/strict";
import { relativeTodoDay, todoDatePatch, canMoveTodo } from "../lib/todo-schedule.js";

test("today uses the current local calendar day, tomorrow rolls over month/year", () => {
  const now = new Date(2026, 11, 31, 23, 59);
  assert.equal(relativeTodoDay(0, now), "2026-12-31");
  assert.equal(relativeTodoDay(1, now), "2027-01-01");
  assert.equal(relativeTodoDay(1, new Date(2028, 1, 28, 22)), "2028-02-29");
  assert.equal(relativeTodoDay(1, new Date(2026, 1, 28, 1)), "2026-03-01");
});

test("rescheduling changes only the two date columns, preserving all other fields", () => {
  assert.deepEqual(todoDatePatch("2026-12-24"), { due_on: "2026-12-24", todo_date: "2026-12-24" });
  for (const day of ["", "2026-02-30", "2026-13-01", "2026-1-1", "not a date"]) {
    assert.throws(() => todoDatePatch(day));
  }
});

test("completed, canceled, and invalid tasks cannot be moved", () => {
  assert.equal(canMoveTodo({ id: "1", status: "open" }), true);
  assert.equal(canMoveTodo({ id: "2", status: "in_progress" }), true);
  assert.equal(canMoveTodo({ id: "3", status: "blocked" }), true);
  for (const item of [{ id: "4", status: "done" }, { id: "5", status: "canceled" }, { id: "6", completed_at: "2026-12-23" }, {}, null]) {
    assert.equal(canMoveTodo(item), false);
  }
});
