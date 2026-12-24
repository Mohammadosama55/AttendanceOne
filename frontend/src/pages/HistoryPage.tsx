import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { apiFetch, formatDateTime, formatMethodLabel, formatShortDate } from "../lib/api";
import { ErrorBanner, PageTransition, SkeletonCard } from "../components/Motion";

export function HistoryPage() {
  const [classes, setClasses] = useState<any[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [classId, setClassId] = useState("");
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selected, setSelected] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/api/classes").then((d) => setClasses(d.classes)).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (classId) qs.set("class_id", classId);
      if (method) qs.set("method", method);
      if (status) qs.set("status", status);
      if (dateFrom) qs.set("date_from", dateFrom);
      if (dateTo) qs.set("date_to", dateTo);
      qs.set("limit", "250");
      const res = await apiFetch(`/api/attendance/history?${qs.toString()}`);
      setRecords(res.records);
      setTotal(res.total);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [classId, method, status, dateFrom, dateTo]);

  useEffect(() => {
    void load();
  }, [load]);

  const badgeClass = (s: string) => {
    if (s === "present") return "bg-[#E3F7EE] text-[#1E5E3F]";
    if (s === "late") return "bg-[#FEF0E6] text-[#9A3412]";
    if (s === "absent") return "bg-[#FEE2E2] text-[#991B1B]";
    return "bg-[#F3F4F6] text-[#374151]";
  };

  return (
    <PageTransition className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111827]">Attendance History</h1>
          <p className="text-sm text-[#6B7280] mt-0.5">{total} matching attendance records</p>
        </div>
      </div>

      {/* Filters */}
      <div className="ao-card grid grid-cols-2 md:grid-cols-5 gap-3 !p-4">
        <select className="ao-input" value={classId} onChange={(e) => setClassId(e.target.value)}>
          <option value="">All classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>Grade {c.label}</option>
          ))}
        </select>
        <select className="ao-input" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="">All methods</option>
          <option value="manual">Manual</option>
          <option value="qr">QR Scan</option>
          <option value="face">Face Kiosk</option>
          <option value="voice">Voiceprint</option>
          <option value="group_photo">Group Photo</option>
        </select>
        <select className="ao-input" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="present">Present</option>
          <option value="late">Late</option>
          <option value="absent">Absent</option>
          <option value="excused">Excused</option>
        </select>
        <input type="date" className="ao-input" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        <input type="date" className="ao-input" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}

      {loading ? (
        <SkeletonCard rows={6} />
      ) : (
        <div className="ao-card !p-0 overflow-hidden">
          <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="ao-th">Date</th>
                  <th className="ao-th">Class</th>
                  <th className="ao-th">Roll</th>
                  <th className="ao-th">Student</th>
                  <th className="ao-th">Status</th>
                  <th className="ao-th">Method</th>
                  <th className="ao-th">Confidence</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelected(r)}
                    className="hover:bg-[#F7FAF8] cursor-pointer transition-colors"
                  >
                    <td className="ao-td text-xs">{formatShortDate(r.held_on)}</td>
                    <td className="ao-td font-medium">{r.class_label}</td>
                    <td className="ao-td font-mono text-xs text-[#6B7280]">{r.roll_no}</td>
                    <td className="ao-td font-medium">{r.student_name}</td>
                    <td className="ao-td">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${badgeClass(r.status)}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="ao-td text-xs text-[#4B5563]">{formatMethodLabel(r.method)}</td>
                    <td className="ao-td text-xs text-[#6B7280]">
                      {r.confidence != null ? `${Math.round(r.confidence * 100)}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detail Drawer */}
      <AnimatePresence>
        {selected && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/25 flex justify-end"
            onClick={() => setSelected(null)}
          >
            <motion.div
              initial={{ x: 340 }}
              animate={{ x: 0 }}
              exit={{ x: 340 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-[380px] bg-white h-full p-6 border-l border-[#E5E7EB] space-y-5 overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-bold text-[#111827]">{selected.student_name}</h2>
                  <p className="text-xs text-[#6B7280]">{selected.roll_no} • Grade {selected.class_label}</p>
                </div>
                <button type="button" onClick={() => setSelected(null)} className="p-1.5 rounded-lg hover:bg-[#F3F4F2]">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <dl className="divide-y divide-[#E5E7EB] text-sm">
                <div className="py-3 flex justify-between"><dt className="text-[#6B7280]">Status</dt><dd className="font-semibold capitalize">{selected.status}</dd></div>
                <div className="py-3 flex justify-between"><dt className="text-[#6B7280]">Method</dt><dd className="font-medium">{formatMethodLabel(selected.method)}</dd></div>
                <div className="py-3 flex justify-between"><dt className="text-[#6B7280]">Confidence</dt><dd>{selected.confidence != null ? `${Math.round(selected.confidence * 100)}%` : "N/A"}</dd></div>
                <div className="py-3 flex justify-between"><dt className="text-[#6B7280]">Date / Period</dt><dd>{selected.held_on} • P{selected.period}</dd></div>
                <div className="py-3 flex justify-between"><dt className="text-[#6B7280]">Marked At</dt><dd>{formatDateTime(selected.marked_at)}</dd></div>
              </dl>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </PageTransition>
  );
}
