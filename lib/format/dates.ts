/** Zimbabwe-friendly date/time formatting (en-GB, Africa/Harare). */

const TZ = "Africa/Harare";
const LOCALE = "en-GB";

export function formatDate(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(LOCALE, {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/** Formal date for letters and pleadings, e.g. 7 September 2026. */
export function formatLongDate(iso: string | Date | null | undefined = new Date()): string {
  const d = !iso ? new Date() : typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(LOCALE, {
    timeZone: TZ,
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function formatDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(LOCALE, {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Format an ISO datetime for use in `<input type="datetime-local">` displayed in
 * Africa/Harare (UTC+2, no DST). Returns "" for null/invalid.
 */
export function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const hour = get("hour");
  // Intl may return "24" for midnight in some environments; normalise to "00"
  const h = hour === "24" ? "00" : hour;
  return `${get("year")}-${get("month")}-${get("day")}T${h}:${get("minute")}`;
}

/**
 * Parse a datetime-local string (e.g. "2026-01-15T10:00") as an Africa/Harare
 * wall-clock time and return the equivalent UTC Date.
 * Harare is UTC+2 year-round (no DST). Returns null for empty/invalid input.
 */
export function parseDatetimeLocalAsHarare(value: string): Date | null {
  if (!value) return null;
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [, y, mo, d, h, min, sec = "0"] = m;
  // Subtract the +02:00 offset to get UTC
  const utcMs = Date.UTC(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h) - 2,
    Number(min),
    Number(sec),
  );
  const result = new Date(utcMs);
  return Number.isNaN(result.getTime()) ? null : result;
}
