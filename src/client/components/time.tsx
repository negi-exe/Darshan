const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "long" });
const agoFormat = new Intl.RelativeTimeFormat(undefined, { numeric: "always" });
const UNITS = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
] as const;

export function Time({ iso }: { iso: string }) {
  const date = new Date(iso);
  return <time dateTime={iso}>{Number.isNaN(date.getTime()) ? iso : timeFormat.format(date)}</time>;
}

/** "3 hours ago", measured when the text is made. Always shown next to the exact time. */
export function describeAge(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1_000);
  const unit = UNITS.find(([, size]) => seconds >= size);
  return unit ? agoFormat.format(-Math.floor(seconds / unit[1]), unit[0]) : "just now";
}
