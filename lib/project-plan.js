export function dateToMonth(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}` : "";
}

export function monthToStartDate(value) {
  const month = validMonth(value);
  return month ? `${month}-01` : null;
}

export function monthToEndDate(value) {
  const month = validMonth(value);
  if (!month) return null;

  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${String(lastDay).padStart(2, "0")}`;
}

export function normalizeYearlyPlan(value) {
  if (!Array.isArray(value)) return [];

  return value.filter(item => item && typeof item === "object").map((item, index) => ({
    ...item,
    id: String(item.id || `year-${index + 1}`),
    year_number: positiveInteger(item.year_number, index + 1),
    label: String(item.label || `${positiveInteger(item.year_number, index + 1)}차년도`),
    start_month: dateToMonth(item.start_month || item.started_on),
    end_month: dateToMonth(item.end_month || item.target_on),
    objective: String(item.objective || ""),
    activities: String(item.activities || item.content || ""),
    deliverables: String(item.deliverables || ""),
    status: validStatus(item.status),
    progress: clampProgress(item.progress)
  }));
}

export function createYearlyPlanItem(yearNumber, id = `year-${yearNumber}`) {
  return {
    id,
    year_number: positiveInteger(yearNumber, 1),
    label: `${positiveInteger(yearNumber, 1)}차년도`,
    start_month: "",
    end_month: "",
    objective: "",
    activities: "",
    deliverables: "",
    status: "planning",
    progress: 0
  };
}

function validMonth(value) {
  const month = dateToMonth(value);
  if (!month) return null;
  const monthNumber = Number(month.slice(5, 7));
  return monthNumber >= 1 && monthNumber <= 12 ? month : null;
}

function positiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function clampProgress(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
}

function validStatus(value) {
  return ["planning", "active", "paused", "completed"].includes(value) ? value : "planning";
}
