import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Search, ShieldCheck, Trash2 } from "lucide-react";
import { apiFetch, formatDateTime } from "../lib/api";
import { useAuth } from "../lib/auth";
import { CountUpNumber, ErrorBanner, PageTransition, SkeletonCard } from "../components/Motion";

export function ConsentPage() {
  const { user } = useAuth();
  const [records, setRecords] = useState<any[]>([]);
  const [summary, setSummary] = useState({ granted: 0, pending: 0, declined: 0, withdrawn: 0 });
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set("status", statusFilter);
      if (search.trim()) qs.set("search", search.trim());
      const res = await apiFetch(`/api/consent?${qs.toString()}`);
      setRecords(res.records);
      setSummary(res.summary);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(t);
  }, [load]);

  const grant = async (rec: any) => {
    const guardian = window.prompt(
      `Enter parent/guardian name to grant ${rec.biometric_type} biometric consent for ${rec.student_name}:`,
      rec.guardian_name || ""
    );
    if (!guardian || guardian.trim().length < 2) return;
    setBusy(rec.id);
    setError(null);
    try {
      await apiFetch("/api/consent/grant", {
        method: "POST",
        body: JSON.stringify({
          student_id: rec.student_id,
          biometric_type: rec.biometric_type,
          guardian_name: guardian.trim(),
        }),
      });
      setToast(`Granted ${rec.biometric_type} consent for ${rec.student_name}.`);
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };

  const withdraw = async (rec: any) => {
    setBusy(rec.id);
    setError(null);
    try {
      const res = await apiFetch("/api/consent/withdraw", {
        method: "POST",
        body: JSON.stringify({
          student_id: rec.student_id,
          biometric_type: rec.biometric_type,
        }),
      });
      setToast(
        `Consent withdrawn for ${rec.student_name} (${rec.biometric_type}). Biometric disabled immediately; deletion scheduled within 24h (${res.purged_immediately} purged now).`
      );
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };

  const decline = async (rec: any) => {
    setBusy(rec.id);
    setError(null);
    try {
      await apiFetch("/api/consent/decline", {
        method: "POST",
        body: JSON.stringify({
          student_id: rec.student_id,
          biometric_type: rec.biometric_type,
        }),
      });
      setToast(`Marked ${rec.biometric_type} consent declined for ${rec.student_name}.`);
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };

  const purgeDue = async () => {
    setError(null);
    try {
      const res = await apiFetch("/api/consent/purge-due", { method: "POST" });
      setToast(`Checked ${res.checked} withdrawn record(s); purged ${res.purged} overdue embedding(s).`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const badge = (s: string) =>
    s === "granted"
      ? "bg-[#E3F7EE] text-[#1E5E3F]"
      : s === "withdrawn"
      ? "bg-[#FEF0E6] text-[#9A3412]"
      : s === "declined"
      ? "bg-[#FEE2E2] text-[#991B1B]"
      : "bg-[#F3F4F2] text-[#4B5563]";

  return (
    <PageTransition className="space-y-6">
      <section className="rounded-[16px] bg-[#1E3A2F] text-white p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-6 h-6 text-[#7DD8B0] shrink-0 mt-0.5" />
          <div>
            <h1 className="text-2xl font-bold">Biometric Consent Ledger</h1>
            <p className="text-sm text-[#D1FAE5]/85 mt-1 max-w-2xl">
              Templates are irreversible mathematical embeddings stored server-side. No face or voice processing can run without a granted record. Withdrawing immediately disables the biometric and queues deletion within 24 hours.
            </p>
          </div>
        </div>
        {(user?.role === "admin" || user?.role === "auditor") && (
          <button type="button" onClick={purgeDue} className="ao-btn-mint shrink-0">
            <Trash2 className="w-4 h-4" />
            Run 24h Purge
          </button>
        )}
      </section>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {(["granted", "pending", "declined", "withdrawn"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setStatusFilter(statusFilter === k ? "" : k)}
            className={`ao-card-hover text-left ${statusFilter === k ? "ring-2 ring-[#7DD8B0]" : ""}`}
          >
            <div className="text-[12px] text-[#6B7280] capitalize">{k}</div>
            <div className="text-[26px] font-bold text-[#111827] mt-1">
              <CountUpNumber value={summary[k]} />
            </div>
          </button>
        ))}
      </div>

      {toast && (
        <div className="rounded-[12px] bg-[#E3F7EE] border border-[#7DD8B0] px-4 py-2.5 text-xs font-medium text-[#1E3A2F] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {toast}
        </div>
      )}
      {error && <ErrorBanner message={error} onRetry={load} />}

      <div className="ao-card !p-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            className="ao-input pl-9"
            placeholder="Filter by student name or roll number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="ao-input w-auto min-w-[160px]" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="granted">Granted</option>
          <option value="pending">Pending</option>
          <option value="declined">Declined</option>
          <option value="withdrawn">Withdrawn</option>
        </select>
      </div>

      {loading ? (
        <SkeletonCard rows={6} />
      ) : (
        <div className="ao-card !p-0 overflow-hidden">
          <div className="overflow-x-auto max-h-[580px] overflow-y-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="ao-th">Roll</th>
                  <th className="ao-th">Student</th>
                  <th className="ao-th">Type</th>
                  <th className="ao-th">Status</th>
                  <th className="ao-th">Guardian</th>
                  <th className="ao-th">Updated / Deletion Due</th>
                  <th className="ao-th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {records.map((rec) => (
                  <tr key={rec.id} className="hover:bg-[#FAFAF8]">
                    <td className="ao-td font-mono text-xs text-[#6B7280]">{rec.roll_no}</td>
                    <td className="ao-td">
                      <div className="font-medium text-[#111827]">{rec.student_name}</div>
                      <div className="text-[11px] text-[#6B7280]">Grade {rec.class_label}</div>
                    </td>
                    <td className="ao-td capitalize text-xs font-medium">{rec.biometric_type}</td>
                    <td className="ao-td">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${badge(rec.status)}`}>
                        {rec.status}
                      </span>
                    </td>
                    <td className="ao-td text-xs text-[#4B5563]">{rec.guardian_name || "—"}</td>
                    <td className="ao-td text-xs text-[#6B7280]">
                      {rec.status === "withdrawn" && rec.deletion_scheduled_at
                        ? `Due ${formatDateTime(rec.deletion_scheduled_at)}`
                        : rec.granted_at
                        ? formatDateTime(rec.granted_at)
                        : "—"}
                    </td>
                    <td className="ao-td text-right whitespace-nowrap">
                      <div className="inline-flex gap-1.5">
                        {rec.status !== "granted" && (
                          <button
                            type="button"
                            disabled={busy === rec.id}
                            onClick={() => grant(rec)}
                            className="rounded-[8px] bg-[#E3F7EE] text-[#1E3A2F] px-2.5 py-1 text-xs font-semibold hover:brightness-95"
                          >
                            Grant
                          </button>
                        )}
                        {rec.status === "pending" && (
                          <button
                            type="button"
                            disabled={busy === rec.id}
                            onClick={() => decline(rec)}
                            className="rounded-[8px] border border-[#E5E7EB] px-2.5 py-1 text-xs font-medium text-[#4B5563] hover:bg-[#F5F5F3]"
                          >
                            Decline
                          </button>
                        )}
                        {rec.status === "granted" && (
                          <button
                            type="button"
                            disabled={busy === rec.id}
                            onClick={() => withdraw(rec)}
                            className="rounded-[8px] bg-[#FEF0E6] text-[#9A3412] px-2.5 py-1 text-xs font-semibold hover:brightness-95"
                          >
                            Withdraw
                          </button>
                        )}
                      </div>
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
