"use client";

import { useEffect, useState } from "react";
import { diagnosticJson } from "@/lib/diagnostics/client";
import { formatDateTime } from "@/lib/format/dates";
import { Button } from "@/components/ui/Button";

type AuditItem = {
  id: string;
  action: string;
  entityType: string | null;
  createdAt: string;
  actorName: string | null;
};

const ACTION_LABELS: Record<string, string> = {
  "client.create": "Created client",
  "client.update": "Updated client",
  "client.archive": "Archived client",
  "client.restore": "Restored client",
  "matter.create": "Created matter",
  "matter.update": "Updated matter",
  "matter.status": "Changed matter status",
  "invoice.create": "Created invoice",
  "invoice.update": "Updated invoice",
  "invoice.approve": "Approved invoice",
  "invoice.payment": "Recorded payment",
  "invoice.reverse": "Reversed payment",
  "trust.deposit": "Trust deposit",
  "trust.withdrawal": "Trust withdrawal",
  "user.create": "Created user",
  "user.update": "Updated user",
  "user.deactivate": "Deactivated user",
  "user.password_reset": "Reset password",
  "staff.create": "Created staff record",
  "staff.update": "Updated staff record",
  "task.create": "Created task",
  "task.complete": "Completed task",
  "task.reopen": "Reopened task",
  "document.upload": "Uploaded document",
  "document.delete": "Deleted document",
  "firm.update": "Updated firm profile",
  "firm.deactivate": "Deactivated firm",
  "leave.request": "Submitted leave request",
  "leave.approve": "Approved leave",
  "leave.decline": "Declined leave",
  "payroll.generate": "Generated payroll",
  "payroll.mark_paid": "Marked payroll paid",
  "settings.update": "Updated settings",
};

function actionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  // Fallback: convert dots and underscores to spaces and title-case
  return action
    .replace(/[._]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const ENTITY_TYPE_OPTIONS = [
  "client",
  "matter",
  "invoice",
  "trust",
  "user",
  "staff",
  "task",
  "document",
  "firm",
  "leave",
  "payroll",
  "settings",
];

export function AuditLogView() {
  const [items, setItems] = useState<AuditItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [filterQ, setFilterQ] = useState("");
  const [filterEntityType, setFilterEntityType] = useState("");
  const [filterLimit, setFilterLimit] = useState("100");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterQ.trim()) params.set("q", filterQ.trim());
      if (filterEntityType) params.set("entityType", filterEntityType);
      params.set("limit", filterLimit || "100");
      const url = `/api/audit${params.toString() ? `?${params.toString()}` : ""}`;
      const result = await diagnosticJson<{ items: AuditItem[] }>(url);
      if (!result.ok || !result.data) {
        setError(result.error?.message ?? "Could not load the audit log.");
        setItems([]);
        return;
      }
      setItems(result.data.items);
    } catch {
      setError("Could not load the audit log.");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="view active scrollable" aria-label="Audit log">
      <div className="panel">
        <div className="panel-head">
          <h3>Audit log</h3>
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            Refresh
          </Button>
        </div>
        <div className="panel-body">
          <p className="muted" style={{ marginTop: 0 }}>
            Recent sensitive actions in this firm. Newest first.
          </p>

          <div className="filter-bar" style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
            <input
              className="filter-input"
              type="search"
              placeholder="Search actions…"
              value={filterQ}
              onChange={(e) => setFilterQ(e.target.value)}
              style={{ flex: "1 1 180px", minWidth: 0 }}
            />
            <select
              className="filter-select"
              value={filterEntityType}
              onChange={(e) => setFilterEntityType(e.target.value)}
              style={{ flex: "0 0 auto" }}
            >
              <option value="">All record types</option>
              {ENTITY_TYPE_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t.charAt(0).toUpperCase() + t.slice(1)}
                </option>
              ))}
            </select>
            <select
              className="filter-select"
              value={filterLimit}
              onChange={(e) => setFilterLimit(e.target.value)}
              style={{ flex: "0 0 auto" }}
            >
              <option value="50">50 rows</option>
              <option value="100">100 rows</option>
              <option value="250">250 rows</option>
              <option value="500">500 rows</option>
            </select>
            <Button size="sm" onClick={() => void load()} disabled={loading}>
              Apply
            </Button>
          </div>

          {error ? <p role="alert">{error}</p> : null}
          {loading ? <p className="muted">Loading the audit log...</p> : null}
          {!loading && !error && items.length === 0 ? (
            <p className="muted">No matching actions recorded.</p>
          ) : null}
          {items.length > 0 ? (
            <table className="data">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>Action</th>
                  <th>Record type</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>{formatDateTime(item.createdAt)}</td>
                    <td>{item.actorName || "Unknown"}</td>
                    <td>{actionLabel(item.action)}</td>
                    <td>{item.entityType ? item.entityType.charAt(0).toUpperCase() + item.entityType.slice(1) : "Firm"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>
      </div>
    </section>
  );
}
