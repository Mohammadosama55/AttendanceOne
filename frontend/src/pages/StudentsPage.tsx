import React, { useCallback, useEffect, useState } from "react";
import { Search } from "lucide-react";
import { apiFetch } from "../lib/api";
import { ErrorBanner, PageTransition, SkeletonCard } from "../components/Motion";

export function StudentsPage() {
  const [classes, setClasses] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [classId, setClassId] = useState("");
  const [search, setSearch] = useState("");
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
      if (search.trim()) qs.set("search", search.trim());
      const res = await apiFetch(`/api/students?${qs.toString()}`);
      setStudents(res.students);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [classId, search]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(t);
  }, [load]);

  const cBadge = (st: string) =>
    st === "granted"
      ? "bg-[#E3F7EE] text-[#1E5E3F]"
      : st === "withdrawn"
      ? "bg-[#FEF0E6] text-[#9A3412]"
      : st === "declined"
      ? "bg-[#FEE2E2] text-[#991B1B]"
      : "bg-[#F3F4F6] text-[#4B5563]";

  return (
    <PageTransition className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#111827]">Students</h1>
        <p className="text-sm text-[#6B7280] mt-0.5">{students.length} enrolled student records</p>
      </div>

      <div className="ao-card !p-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            className="ao-input pl-9"
            placeholder="Search by student name or roll number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="ao-input w-auto min-w-[160px]" value={classId} onChange={(e) => setClassId(e.target.value)}>
          <option value="">All 12 sections</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>Grade {c.label}</option>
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
                  <th className="ao-th">Roll</th>
                  <th className="ao-th">Name</th>
                  <th className="ao-th">Class</th>
                  <th className="ao-th">Attendance</th>
                  <th className="ao-th">Face Consent</th>
                  <th className="ao-th">Voice Consent</th>
                  <th className="ao-th">Templates</th>
                </tr>
              </thead>
              <tbody>
                {students.map((st) => (
                  <tr key={st.id} className="hover:bg-[#FAFAF8]">
                    <td className="ao-td font-mono text-xs text-[#6B7280]">{st.roll_no}</td>
                    <td className="ao-td">
                      <div className="font-medium text-[#111827]">{st.name}</div>
                      <div className="text-[11px] text-[#6B7280]">{st.email}</div>
                    </td>
                    <td className="ao-td font-medium">{st.class_label}</td>
                    <td className="ao-td">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          st.attendance_pct < 85
                            ? "bg-[#FEF0E6] text-[#9A3412]"
                            : "bg-[#E3F7EE] text-[#1E5E3F]"
                        }`}
                      >
                        {st.attendance_pct}%
                      </span>
                    </td>
                    <td className="ao-td">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize ${cBadge(st.face_consent)}`}>
                        {st.face_consent}
                      </span>
                    </td>
                    <td className="ao-td">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize ${cBadge(st.voice_consent)}`}>
                        {st.voice_consent}
                      </span>
                    </td>
                    <td className="ao-td text-xs text-[#6B7280]">
                      {st.face_enrolled || st.voice_enrolled
                        ? [st.face_enrolled ? "Face" : "", st.voice_enrolled ? "Voice" : ""].filter(Boolean).join(" + ")
                        : "None yet"}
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
