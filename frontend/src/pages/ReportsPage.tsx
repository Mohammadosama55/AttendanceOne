import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Download } from "lucide-react";
import { apiFetch, formatMethodLabel, formatShortDate } from "../lib/api";
import {
  CountUpNumber,
  ErrorBanner,
  HorizontalProgressBar,
  PageTransition,
  SkeletonCard,
  VerticalBarChart,
} from "../components/Motion";

export function ReportsPage() {
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [classes, setClasses] = useState<any[]>([]);
  const [classId, setClassId] = useState("");
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/api/classes").then((d) => setClasses(d.classes)).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ period });
      if (classId) qs.set("class_id", classId);
      const res = await apiFetch(`/api/reports/summary?${qs.toString()}`);
      setReport(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [period, classId]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportCsv = () => {
    const qs = new URLSearchParams({ period });
    if (classId) qs.set("class_id", classId);
    window.location.href = `/api/reports/export.csv?${qs.toString()}`;
  };

  const t = report?.totals;
  const maxMethod = Math.max(1, ...(report?.method_mix || []).map((m: any) => m.count));

  return (
    <PageTransition className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#111827]">Reports & Analytics</h1>
          <p className="text-sm text-[#6B7280] mt-0.5">
            Pandas-aggregated daily, weekly, and monthly attendance with CSV export
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-[12px] bg-white border border-[#E5E7EB] p-1">
            {(["daily", "weekly", "monthly"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 rounded-[9px] text-xs font-medium capitalize transition ${
                  period === p ? "bg-[#1E3A2F] text-white" : "text-[#4B5563]"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <select className="ao-input w-auto min-w-[140px]" value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">All sections</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>Grade {c.label}</option>
            ))}
          </select>
          <button type="button" onClick={exportCsv} className="ao-btn-primary">
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}

      {loading && !report ? (
        <SkeletonCard rows={5} />
      ) : t ? (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="ao-card-hover">
              <div className="text-[12px] text-[#6B7280]">Attendance Rate</div>
              <div className="text-[26px] font-bold text-[#1E3A2F] mt-1">
                <CountUpNumber value={t.attendance_pct} decimals={1} suffix="%" />
              </div>
            </div>
            <div className="ao-card-hover">
              <div className="text-[12px] text-[#6B7280]">Present</div>
              <div className="text-[26px] font-bold text-[#1E5E3F] mt-1">
                <CountUpNumber value={t.present} />
              </div>
            </div>
            <div className="ao-card-hover">
              <div className="text-[12px] text-[#6B7280]">Late</div>
              <div className="text-[26px] font-bold text-[#D97706] mt-1">
                <CountUpNumber value={t.late} />
              </div>
            </div>
            <div className="ao-card-hover">
              <div className="text-[12px] text-[#6B7280]">Absent</div>
              <div className="text-[26px] font-bold text-[#9A3412] mt-1">
                <CountUpNumber value={t.absent} />
              </div>
            </div>
            <div className="ao-card-hover border-[#F5A46B]">
              <div className="text-[12px] text-[#9A3412] flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-[#F5A46B]" />
                At-Risk (&lt;{report.at_risk_threshold_pct}%)
              </div>
              <div className="text-[26px] font-bold text-[#9A3412] mt-1">
                <CountUpNumber value={t.at_risk_count} />
              </div>
            </div>
          </section>

          <section className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 ao-card-hover">
              <h2 className="text-sm font-semibold text-[#111827] mb-5">By Date</h2>
              <VerticalBarChart
                data={(report.by_date || []).map((d: any) => ({
                  label: formatShortDate(d.held_on),
                  value: d.attendance_pct,
                  sublabel: `${d.attendance_pct}%`,
                }))}
                maxValue={100}
                highlightIndex={(report.by_date || []).length - 1}
              />
            </div>

            <div className="lg:col-span-5 ao-card-hover space-y-3">
              <h2 className="text-sm font-semibold text-[#111827]">Capture Method Mix</h2>
              {(report.method_mix || []).map((m: any, i: number) => (
                <div key={m.method} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-[#374151]">{formatMethodLabel(m.method)}</span>
                    <span className="text-[#6B7280]">{m.count} ({m.pct}%)</span>
                  </div>
                  <HorizontalProgressBar
                    pct={(m.count / maxMethod) * 100}
                    color={m.method === "manual" ? "#1E3A2F" : "#7DD8B0"}
                    delay={i * 0.08}
                  />
                </div>
              ))}
            </div>
          </section>

          {/* At-Risk Table */}
          <section className="ao-card !p-0 overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E5E7EB] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#111827] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#F5A46B]" />
                At-Risk Students (Below {report.at_risk_threshold_pct}%)
              </h2>
              <span className="text-xs font-semibold text-[#9A3412] bg-[#FEF0E6] px-2.5 py-1 rounded-full">
                {(report.at_risk_students || []).length} flagged
              </span>
            </div>
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="ao-th">Roll</th>
                    <th className="ao-th">Student</th>
                    <th className="ao-th">Class</th>
                    <th className="ao-th">Present</th>
                    <th className="ao-th">Late</th>
                    <th className="ao-th">Absent</th>
                    <th className="ao-th">Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {(report.at_risk_students || []).map((st: any) => (
                    <tr key={st.student_id} className="hover:bg-[#FFF8F3]">
                      <td className="ao-td font-mono text-xs text-[#6B7280]">{st.roll_no}</td>
                      <td className="ao-td font-medium">{st.student_name}</td>
                      <td className="ao-td">{st.class_label}</td>
                      <td className="ao-td">{st.present}</td>
                      <td className="ao-td">{st.late}</td>
                      <td className="ao-td text-[#9A3412] font-semibold">{st.absent}</td>
                      <td className="ao-td">
                        <span className="rounded-full bg-[#FEF0E6] text-[#9A3412] px-2.5 py-0.5 text-xs font-bold">
                          {st.attendance_pct}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </PageTransition>
  );
}
