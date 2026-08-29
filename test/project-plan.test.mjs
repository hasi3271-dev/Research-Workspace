import assert from "node:assert/strict";
import test from "node:test";
import {
  createYearlyPlanItem,
  dateToMonth,
  monthToEndDate,
  monthToStartDate,
  normalizeYearlyPlan
} from "../lib/project-plan.js";

test("converts project month values to database dates", () => {
  assert.equal(monthToStartDate("2026-03"), "2026-03-01");
  assert.equal(monthToEndDate("2028-02"), "2028-02-29");
  assert.equal(dateToMonth("2028-02-29"), "2028-02");
  assert.equal(monthToStartDate(""), null);
});

test("normalizes yearly plans while preserving unknown metadata", () => {
  const plan = normalizeYearlyPlan([{
    year_number: 2,
    started_on: "2027-03-01",
    target_on: "2028-02-29",
    content: "Run the second-year experiments",
    progress: 120,
    unknown: "preserve"
  }]);

  assert.deepEqual(plan[0], {
    year_number: 2,
    started_on: "2027-03-01",
    target_on: "2028-02-29",
    content: "Run the second-year experiments",
    progress: 100,
    unknown: "preserve",
    id: "year-1",
    label: "2차년도",
    start_month: "2027-03",
    end_month: "2028-02",
    objective: "",
    activities: "Run the second-year experiments",
    deliverables: "",
    status: "planning"
  });
});

test("creates an editable yearly plan row", () => {
  assert.deepEqual(createYearlyPlanItem(3, "fixed-id"), {
    id: "fixed-id",
    year_number: 3,
    label: "3차년도",
    start_month: "",
    end_month: "",
    objective: "",
    activities: "",
    deliverables: "",
    status: "planning",
    progress: 0
  });
});
