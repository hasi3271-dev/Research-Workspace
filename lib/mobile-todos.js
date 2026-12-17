export function localDay(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")].join("-");
}

export function mobileTodos(items, day) {
  return items.filter(item => (item.due_on || item.todo_date) === day);
}

export function notionLink(value) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
    if (!["app.notion.com", "notion.so", "www.notion.so"].includes(url.hostname)
        && !url.hostname.endsWith(".notion.site")) return "";
    return url.href;
  } catch {
    return "";
  }
}
