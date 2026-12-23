import { localDay } from "./mobile-todos.js";

// Use the device's calendar day rather than UTC, including at midnight.
export function relativeTodoDay(days = 0, now = new Date()) {
  const date = new Date(now.getTime());
  date.setDate(date.getDate() + days);
  return localDay(date);
}

export function todoDatePatch(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      localDay(new Date(day + "T12:00:00")) !== day) {
    throw new Error("올바른 날짜를 선택해 주세요.");
  }
  // Both columns are used by existing planner/mobile records.
  return { due_on: day, todo_date: day };
}

export function canMoveTodo(item) {
  return Boolean(item?.id) && !item.completed_at && !["done", "canceled"].includes(item.status);
}
