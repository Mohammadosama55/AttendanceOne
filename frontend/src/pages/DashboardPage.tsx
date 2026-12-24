import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  QrCode,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, formatMethodLabel, formatShortDate, formatDateTime } from "../lib/api";
import { useAuth } from "../lib/auth";
import {
  CountUpNumber,
  ErrorBanner,
  HorizontalProgressBar,
  PageTransition,
  SkeletonCard,
  VerticalBarChart,
} from "../components/Motion";

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [rangeMode, setRangeMode] = useState<"day" | "week" | "month">("week");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (mode: "day" | "week" | "month") => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/dashboard?range_mode=${mode}`);
      setData(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(rangeMode);
  }, [rangeMode, load]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="ao-skeleton h-[120px] rounded-[16px]" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7"><SkeletonCard rows={4} /></div>
          <div className="lg:col-span-5"><SkeletonCard rows={4} /></div>
        </div>
      </div>
    );
  }

  const k = data?.kpis;
  const dailyTrend: any[] = data?.daily_trend || [];
  const methodMix: any[] = data?.method_mix || [];
  const maxMethodCount = Math.max(1, ...methodMix.map((m) => m.count));
  const atRisk: any[] = data?.at_risk_preview || [];
  const classRates: any[] = data?.class_rates || [];
  const recentAudit: any[] = data?.recent_audit || [];

  return (
    <PageTransition className="space-y-6">
      {/* Dark green header banner */}
      <section className="rounded-[16px] bg-[#1E3A2F] text-white p-6 md:p-7 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="text-[12px] font-medium text-[#7DD8B0] uppercase tracking-wider">
            Green Valley High School • AttendanceOne
          </div>
          <h1 className="text-2xl font-bold mt-1 tracking-tight">
            {user?.name} — {user?.role === "student" ? `Grade ${user?.class_label || ""}` : "Campus Operations"}
          </h1>
          <p className="text-sm text-[#D1FAE5]/80 mt-1">
            {k ? `${k.total_students} students across ${k.total_classes} sections • ${k.total_sessions} sessions recorded` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Day / Week / Month toggle */}
          <div className="inline-flex rounded-[12px] bg-white/10 p-1">
            {(["day", "week", "month"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setRangeMode(m)}
                className={`px-3 py-1.5 rounded-[9px] text-xs font-medium capitalize transition ${
                  rangeMode === m
                    ? "bg-[#7DD8B0] text-[#1E3A2F]"
                    : "text-[#D1FAE5] hover:text-white"
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {user?.role === "student" ? (
            <button type="button" onClick={() => navigate("/checkin")} className="ao-btn-mint">
              <QrCode className="w-4 h-4" />
              QR Check-in
            </button>
          ) : (
            <button type="button" onClick={() => navigate("/attendance/take")} className="ao-btn-mint">
              <ClipboardCheck className="w-4 h-4" />
              Take Attendance
            </button>
          )}
        </div>
      </section>

      {error && <ErrorBanner message={error} onRetry={() => load(rangeMode)} />}

      {/* Student personal card when signed in as student */}
      {user?.role === "student" && data?.personal && (
        <section className="ao-card-hover grid grid-cols-2 sm:grid-cols-4 gap-6">
          <div>
            <div className="text-[12px] text-[#6B7280]">My Attendance</div>
            <div className="text-[28px] font-bold text-[#1E3A2F] mt-1">
              <CountUpNumber value={data.personal.attendance_pct} decimals={1} suffix="%" />
            </div>
          </div>
          <div>
            <div className="text-[12px] text-[#6B7280]">Present</div>
            <div className="text-[28px] font-bold text-[#1E5E3F] mt-1">
              <CountUpNumber value={data.personal.present} />
            </div>
          </div>
          <div>
            <div className="text-[12px] text-[#6B7280]">Late</div>
            <div className="text-[28px] font-bold text-[#D97706] mt-1">
              <CountUpNumber value={data.personal.late} />
            </div>
          </div>
          <div>
            <div className="text-[12px] text-[#6B7280]">Absent</div>
            <div className="text-[28px] font-bold text-[#F5A46B] mt-1">
              <CountUpNumber value={data.personal.absent} />
            </div>
          </div>
        </section>
      )}

      {/* Asymmetric Bento Row 1 */}
      {k && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Primary Focus Bar Chart (7 cols) */}
          <div className="lg:col-span-7 ao-card-hover flex flex-col justify-between">
            <div className="flex items-start justify-between gap-4 mb-6">
              <div>
                <div className="text-[12px] font-medium text-[#6B7280]">Attendance Rate ({rangeMode})</div>
                <div className="text-[28px] font-bold text-[#111827] mt-0.5 flex items-baseline gap-2">
                  <CountUpNumber value={k.attendance_pct} decimals={1} suffix="%" />
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-[#E3F7EE] text-[#1E5E3F]">
                    {k.present_count} present
                  </span>
                </div>
              </div>
              <div className="text-right text-[12px] text-[#6B7280]">
                <div>{k.late_count} late</div>
                <div>{k.absent_count} absent</div>
              </div>
            </div>

            <VerticalBarChart
              data={dailyTrend.map((d) => ({
                label: formatShortDate(d.date),
                value: d.pct,
                sublabel: `${d.pct}%`,
              }))}
              maxValue={100}
              highlightIndex={dailyTrend.length - 1}
              height={180}
            />
          </div>

          {/* Right stacked summary (5 cols) */}
          <div className="lg:col-span-5 grid grid-rows-2 gap-6">
            <div className="ao-card-hover">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <div className="text-[12px] text-[#6B7280]">Method Mix</div>
                  <div className="text-[24px] font-bold text-[#111827]">
                    <CountUpNumber value={k.total_records} />
                  </div>
                </div>
                <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-[#F3F4F2] text-[#4B5563]">
                  5 methods
                </span>
              </div>
              <div className="space-y-2.5">
                {methodMix.map((m, i) => (
                  <div key={m.method} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#374151] font-medium">{formatMethodLabel(m.method)}</span>
                      <span className="text-[#6B7280]">{m.count} ({m.pct}%)</span>
                    </div>
                    <HorizontalProgressBar
                      pct={(m.count / maxMethodCount) * 100}
                      color={m.method === "manual" ? "#1E3A2F" : m.method === "qr" ? "#1E5E3F" : "#7DD8B0"}
                      delay={i * 0.08}
                      height={7}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="ao-card-hover grid grid-cols-2 gap-4 items-center">
              <div>
                <div className="flex items-center gap-1.5 text-[12px] text-[#6B7280]">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#F5A46B]" />
                  At-Risk (&lt;{k.at_risk_threshold_pct}%)
                </div>
                <div className="text-[28px] font-bold text-[#111827] mt-1">
                  <CountUpNumber value={k.at_risk_count} />
                </div>
                <div className="text-[11px] text-[#B45309] font-medium mt-0.5">Needs follow-up</div>
              </div>
              <div className="pl-4 border-l border-[#E5E7EB]">
                <div className="flex items-center gap-1.5 text-[12px] text-[#6B7280]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#1E5E3F]" />
                  Consent Granted
                </div>
                <div className="text-[28px] font-bold text-[#111827] mt-1">
                  <CountUpNumber value={k.consent_granted} />
                </div>
                <div className="text-[11px] text-[#6B7280] mt-0.5">
                  {k.consent_pending} pending • {k.consent_withdrawn} withdrawn
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Asymmetric Bento Row 2 */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Section Rates */}
        <div className="lg:col-span-5 ao-card-hover">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#111827]">Class Sections</h2>
            <button
              type="button"
              onClick={() => navigate("/classes")}
              className="text-xs font-medium text-[#1E3A2F] inline-flex items-center gap-1 hover:underline"
            >
              All 12 <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-x-5 gap-y-3">
            {classRates.map((c, idx) => (
              <div key={c.class_id} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-[#111827]">{c.label}</span>
                  <span className={c.pct < 85 ? "text-[#B45309] font-semibold" : "text-[#6B7280]"}>
                    {c.pct}%
                  </span>
                </div>
                <HorizontalProgressBar
                  pct={c.pct}
                  color={c.pct < 85 ? "#F5A46B" : c.pct >= 93 ? "#1E5E3F" : "#7DD8B0"}
                  delay={idx * 0.04}
                  height={6}
                />
              </div>
            ))}
          </div>
        </div>

        {/* At-Risk Preview */}
        <div className="lg:col-span-4 ao-card-hover">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#111827]">At-Risk Students</h2>
            {user?.role !== "student" && (
              <button
                type="button"
                onClick={() => navigate("/reports")}
                className="text-xs font-medium text-[#1E3A2F] inline-flex items-center gap-1 hover:underline"
              >
                Full report <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
          {atRisk.length === 0 ? (
            <p className="text-xs text-[#6B7280]">No students below 85% in this window.</p>
          ) : (
            <div className="divide-y divide-[#E5E7EB]">
              {atRisk.map((st) => (
                <div key={st.student_id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#111827] truncate">{st.name}</div>
                    <div className="text-[11px] text-[#6B7280]">
                      {st.roll_no} • Grade {st.class_label}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#FEF0E6] text-[#9A3412] px-2.5 py-0.5 text-xs font-semibold">
                    {st.attendance_pct}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Live Audit Preview */}
        <div className="lg:col-span-3 ao-card-hover">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#111827]">Recent Audit</h2>
            {user?.role !== "student" && (
              <button
                type="button"
                onClick={() => navigate("/audit")}
                className="text-xs font-medium text-[#1E3A2F] hover:underline"
              >
                Log
              </button>
            )}
          </div>
          <div className="space-y-2.5">
            {recentAudit.slice(0, 5).map((ev) => (
              <div key={ev.id} className="text-xs border-l-2 border-[#7DD8B0] pl-2.5">
                <div className="font-medium text-[#111827]">{ev.action.replace(/_/g, " ")}</div>
                <div className="text-[11px] text-[#6B7280]">{formatDateTime(ev.ts)}</div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </PageTransition>
  );
}
