import React, { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import { ErrorBanner, PageTransition, SkeletonCard } from "../components/Motion";

export function StaffPage() {
  const [staff, setStaff] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/api/staff")
      .then((d) => setStaff(d.staff))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageTransition className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#111827]">Faculty & Staff</h1>
        <p className="text-sm text-[#6B7280] mt-0.5">{staff.length} staff accounts (14 teachers, admin & compliance auditor)</p>
      </div>
      {error && <ErrorBanner message={error} />}
      {loading ? (
        <SkeletonCard rows={6} />
      ) : (
        <div className="ao-card !p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="ao-th">Name</th>
                  <th className="ao-th">Title</th>
                  <th className="ao-th">Role</th>
                  <th className="ao-th">Homeroom</th>
                  <th className="ao-th">Email</th>
                </tr>
              </thead>
              <tbody>
                {staff.map((st) => (
                  <tr key={st.id} className="hover:bg-[#FAFAF8]">
                    <td className="ao-td font-medium text-[#111827]">{st.name}</td>
                    <td className="ao-td text-xs text-[#4B5563]">{st.title || "—"}</td>
                    <td className="ao-td">
                      <span className="rounded-full bg-[#E3F7EE] text-[#1E3A2F] px-2.5 py-0.5 text-xs font-medium capitalize">
                        {st.role}
                      </span>
                    </td>
                    <td className="ao-td text-xs font-medium">{st.homeroom_class ? `Grade ${st.homeroom_class}` : "—"}</td>
                    <td className="ao-td text-xs text-[#6B7280]">{st.email}</td>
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
