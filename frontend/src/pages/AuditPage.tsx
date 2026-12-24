import React, { useCallback, useEffect, useState } from "react";
import { apiFetch, formatDateTime } from "../lib/api";
import { ErrorBanner, PageTransition, SkeletonCard } from "../components/Motion";

const ACTIONS = [
  "",
  "attendance_marked",
  "attendance_updated",
  "duplicate_suppressed",
  "qr_minted",
  "qr_redeemed",
  "session_opened",
  "session_closed",
  "consent_granted",
  "consent_declined",
  "consent_withdrawn",
  "embedding_deletion_queued",
  "embedding_deleted",
  "face_enrolled",
  "voice_enrolled",
  "login_succeeded",
  "login_failed",
];

export function AuditPage() {
  const [action, setAction] = useState("");
  const [entries, setEntries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = action ? `?action=${encodeURIComponent(action)}` : "";
      const res = await apiFetch(`/api/audit${qs}`);
      setEntries(res.entries);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [action]);

  useEffect(() => {
    void load();
  }, [load]);

  const badge = (a: string) => {
    if (a.includes("duplicate")) return "bg-[#FEF0E6] text-[#9A3412]";
    if (a.includes("withdraw") || a.includes("failed") || a.includes("deleted")) return "bg-[#FEE2E2] text-[#991B1B]";
    if (a.includes("granted") || a.includes("succeeded") || a.includes("enrolled")) return "bg-[#E3F7EE] text-[#1E5E3F]";
    return "bg-[#F3F4F2] text-[#374151]";
  };

  return (
    <PageTransition className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111827]">Audit Log</h1>
          <p className="text-sm text-[#6B7280] mt-0.5">
            Append-only log of manual edits, QR redemptions, duplicate suppressions, and consent changes
          </p>
        </div>
        <select className="ao-input w-auto min-w-[220px]" value={action} onChange={(e) => setAction(e.target.value)}>
          {ACTIONS.map((a) => (
            <option key={a || "all"} value={a}>{a ? a.replace(/_/g, " ") : "All actions"}</option>
          ))}
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading ? (
        <SkeletonCard rows={6} />
      ) : (
        <div className="ao-card !p-0 overflow-hidden">
          <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="ao-th">Time</th>
                  <th className="ao-th">Action</th>
                  <th className="ao-th">Actor</th>
                  <th className="ao-th">Device / IP</th>
                  <th className="ao-th">Detail</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((ev) => (
                  <tr key={ev.id} className="hover:bg-[#FAFAF8]">
                    <td className="ao-td text-xs whitespace-nowrap text-[#6B7280]">{formatDateTime(ev.ts)}</td>
                    <td className="ao-td">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge(ev.action)}`}>
                        {ev.action}
                      </span>
                    </td>
                    <td className="ao-td text-xs">
                      <div className="font-medium text-[#111827]">{ev.actor_email || "System"}</div>
                      <div className="text-[11px] text-[#6B7280] capitalize">{ev.actor_role || "system"}</div>
                    </td>
                    <td className="ao-td text-xs text-[#6B7280]">
                      <div>{ev.device || "—"}</div>
                      <div className="font-mono text-[11px]">{ev.ip || "—"}</div>
                    </td>
                    <td className="ao-td font-mono text-[11px] text-[#4B5563] max-w-[320px] truncate" title={JSON.stringify(ev.detail)}>
                      {JSON.stringify(ev.detail)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </PageTransition>
  );
}
