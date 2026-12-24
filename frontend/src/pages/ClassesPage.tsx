import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClipboardCheck, Users } from "lucide-react";
import { apiFetch } from "../lib/api";
import { useAuth } from "../lib/auth";
import { CountUpNumber, ErrorBanner, PageTransition, SkeletonCard } from "../components/Motion";

export function ClassesPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [classes, setClasses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/api/classes")
      .then((d) => setClasses(d.classes))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageTransition className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#111827]">Classes</h1>
        <p className="text-sm text-[#6B7280] mt-0.5">3 grades • 12 sections at Green Valley High School</p>
      </div>

      {error && <ErrorBanner message={error} />}
      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} rows={2} />)}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {classes.map((c) => (
            <div key={c.id} className="ao-card-hover flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center rounded-full bg-[#E3F7EE] text-[#1E3A2F] px-2.5 py-0.5 text-xs font-semibold">
                    Grade {c.grade}
                  </span>
                  <span className="text-xs text-[#6B7280] flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" />
                    <CountUpNumber value={c.student_count} duration={0.7} />
                  </span>
                </div>
                <div className="text-[26px] font-bold text-[#111827] mt-3">
                  Section {c.label}
                </div>
                <div className="text-xs text-[#6B7280] mt-1">
                  Homeroom: <span className="font-medium text-[#111827]">{c.homeroom_teacher_name || "Unassigned"}</span>
                </div>
              </div>
              {(user?.role === "teacher" || user?.role === "admin") && (
                <button
                  type="button"
                  onClick={() => navigate(`/attendance/take?class_id=${c.id}`)}
                  className="ao-btn-secondary w-full !py-2 text-xs"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  Take Attendance
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </PageTransition>
  );
}
