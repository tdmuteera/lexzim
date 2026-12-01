import { AuthError } from "@/lib/auth/types";
import {
  AREA_OF_LAW_OPTIONS,
  type AreaOfLaw,
  type MatterStatus,
} from "@/lib/db/mvp-types";
import { parseDatetimeLocalAsHarare } from "@/lib/format/dates";

export const MATTER_STATUSES: MatterStatus[] = [
  "prospective",
  "open",
  "on_hold",
  "closed",
  "archived",
];

export const OPEN_MATTER_STATUSES: MatterStatus[] = ["open", "on_hold"];
export const PROSPECTIVE_MATTER_STATUSES: MatterStatus[] = ["prospective"];
export const CLOSED_MATTER_STATUSES: MatterStatus[] = ["closed", "archived"];

export const MATTER_PRIORITIES = ["low", "normal", "high", "urgent"] as const;

export type MatterInput = {
  clientId: string;
  title: string;
  description?: string | null;
  areaOfLaw: AreaOfLaw | string;
  status?: MatterStatus;
  matterNumber?: string | null;
  fileRef?: string | null;
  courtName?: string | null;
  caseNumber?: string | null;
  responsibleLawyerId?: string | null;
  nextHearingAt?: string | null;
  priority?: string | null;
};

function trimOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function requireString(value: unknown, label: string): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) throw new AuthError("validation", `${label} is required.`);
  return trimmed;
}

export function parseMatterInput(body: unknown, opts?: { requireClientId?: boolean }): MatterInput {
  if (!body || typeof body !== "object") {
    throw new AuthError("validation", "Invalid matter payload.");
  }
  const raw = body as Record<string, unknown>;
  const requireClientId = opts?.requireClientId !== false;

  const clientId = trimOrNull(raw.clientId);
  if (requireClientId && !clientId) {
    throw new AuthError("validation", "Client is required.");
  }

  const areaOfLaw = requireString(raw.areaOfLaw, "Area of law");
  if (!AREA_OF_LAW_OPTIONS.includes(areaOfLaw as AreaOfLaw)) {
    throw new AuthError("validation", "Invalid area of law.");
  }

  let status: MatterStatus | undefined;
  if (raw.status !== undefined && raw.status !== null && raw.status !== "") {
    if (!MATTER_STATUSES.includes(raw.status as MatterStatus)) {
      throw new AuthError("validation", "Invalid matter status.");
    }
    status = raw.status as MatterStatus;
  }

  const priority = trimOrNull(raw.priority) ?? "normal";
  if (!MATTER_PRIORITIES.includes(priority as (typeof MATTER_PRIORITIES)[number])) {
    throw new AuthError("validation", "Invalid priority.");
  }

  const nextHearingRaw = trimOrNull(raw.nextHearingAt);
  let nextHearingAt: string | null = null;
  if (nextHearingRaw) {
    // datetime-local inputs (no timezone suffix) are interpreted as Africa/Harare (UTC+2)
    const datetimeLocalPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
    if (datetimeLocalPattern.test(nextHearingRaw)) {
      const parsed = parseDatetimeLocalAsHarare(nextHearingRaw);
      if (!parsed) {
        throw new AuthError("validation", "Next hearing date is invalid.");
      }
      nextHearingAt = parsed.toISOString();
    } else if (!Number.isNaN(Date.parse(nextHearingRaw))) {
      // Already a full ISO string with timezone — keep as-is
      nextHearingAt = nextHearingRaw;
    } else {
      throw new AuthError("validation", "Next hearing date is invalid.");
    }
  }

  const title = requireString(raw.title, "Title");
  if (title.length > 200) {
    throw new AuthError("validation", "Title must be 200 characters or fewer.");
  }

  return {
    clientId: clientId ?? "",
    title,
    description: trimOrNull(raw.description),
    areaOfLaw,
    status,
    matterNumber: trimOrNull(raw.matterNumber),
    fileRef: trimOrNull(raw.fileRef),
    courtName: trimOrNull(raw.courtName),
    caseNumber: trimOrNull(raw.caseNumber),
    responsibleLawyerId: trimOrNull(raw.responsibleLawyerId),
    nextHearingAt,
    priority,
  };
}

export function parseMatterStatus(body: unknown): MatterStatus {
  if (!body || typeof body !== "object") {
    throw new AuthError("validation", "Invalid status payload.");
  }
  const status = (body as Record<string, unknown>).status;
  if (!MATTER_STATUSES.includes(status as MatterStatus)) {
    throw new AuthError("validation", "Invalid matter status.");
  }
  return status as MatterStatus;
}

export function statusLabel(status: string): string {
  switch (status) {
    case "prospective":
      return "Prospective";
    case "open":
      return "Open";
    case "on_hold":
      return "On hold";
    case "closed":
      return "Closed";
    case "archived":
      return "Archived";
    default:
      return status;
  }
}
