import React, { useEffect, useState } from "react";
import { CheckCircle2, Save } from "lucide-react";
import { apiFetch } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ErrorBanner, PageTransition, SkeletonCard } from "../components/Motion";

export function SettingsPage() {
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    apiFetch("/api/settings")
      .then((res) => setData(res))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    if (!data) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          bell_schedule: data.bell_schedule,
          biometrics: data.biometrics,
        }),
      });
      setData(updated);
      setSaved(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <SkeletonCard rows={6} />;

  const isAdmin = user?.role === "admin";

  return (
    <PageTransition className="space-y-6 max-w-[920px]">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#111827]">Settings</h1>
          <p className="text-sm text-[#6B7280] mt-0.5">
            Bell schedule, late threshold, and biometric recognition confidence thresholds
          </p>
        </div>
        {isAdmin && (
          <button type="button" onClick={save} disabled={busy} className="ao-btn-primary">
            <Save className="w-4 h-4" />
            {busy ? "Saving..." : "Save Settings"}
          </button>
        )}
      </div>

      {error && <ErrorBanner message={error} />}
      {saved && (
        <div className="rounded-[12px] bg-[#E3F7EE] border border-[#7DD8B0] px-4 py-2.5 text-xs font-medium text-[#1E3A2F] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          Settings saved to Supabase and logged in the audit trail.
        </div>
      )}

      {data && (
        <>
          <section className="ao-card space-y-4">
            <h2 className="text-sm font-semibold text-[#111827]">Biometric Thresholds & Engine Status</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="ao-label">Face Distance Threshold</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.2"
                  max="1.0"
                  disabled={!isAdmin}
                  className="ao-input"
                  value={data.biometrics.face_distance_threshold}
                  onChange={(e) =>
                    setData({
                      ...data,
                      biometrics: { ...data.biometrics, face_distance_threshold: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="ao-label">Voice Cosine Threshold</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.4"
                  max="0.98"
                  disabled={!isAdmin}
                  className="ao-input"
                  value={data.biometrics.voice_cosine_threshold}
                  onChange={(e) =>
                    setData({
                      ...data,
                      biometrics: { ...data.biometrics, voice_cosine_threshold: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="ao-label">QR TTL (seconds)</label>
                <input
                  type="number"
                  min="15"
                  max="120"
                  disabled={!isAdmin}
                  className="ao-input"
                  value={data.biometrics.qr_ttl_seconds}
                  onChange={(e) =>
                    setData({
                      ...data,
                      biometrics: { ...data.biometrics, qr_ttl_seconds: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="ao-label">At-Risk Cutoff (%)</label>
                <input
                  type="number"
                  min="50"
                  max="99"
                  disabled={!isAdmin}
                  className="ao-input"
                  value={data.bell_schedule.at_risk_threshold_pct}
                  onChange={(e) =>
                    setData({
                      ...data,
                      bell_schedule: { ...data.bell_schedule, at_risk_threshold_pct: Number(e.target.value) },
                    })
                  }
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 pt-2">
              <div className="rounded-[12px] border border-[#E5E7EB] p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#111827]">Face Engine</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${
                      data.engines.face.available ? "bg-[#E3F7EE] text-[#1E5E3F]" : "bg-[#FEF0E6] text-[#9A3412]"
                    }`}
                  >
                    {data.engines.face.available ? "Ready" : "Unavailable"}
                  </span>
                </div>
                <div className="text-[#6B7280] mt-1">{data.engines.face.reason || data.engines.face.engine}</div>
              </div>
              <div className="rounded-[12px] border border-[#E5E7EB] p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#111827]">Voice Engine</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${
                      data.engines.voice.available ? "bg-[#E3F7EE] text-[#1E5E3F]" : "bg-[#FEF0E6] text-[#9A3412]"
                    }`}
                  >
                    {data.engines.voice.available ? "Ready" : "Unavailable"}
                  </span>
                </div>
                <div className="text-[#6B7280] mt-1">{data.engines.voice.reason || data.engines.voice.note}</div>
              </div>
            </div>
          </section>

          <section className="ao-card space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#111827]">Bell Schedule</h2>
              <div className="text-xs text-[#6B7280]">
                Late threshold:{" "}
                <input
                  type="number"
                  disabled={!isAdmin}
                  value={data.bell_schedule.late_threshold_minutes}
                  onChange={(e) =>
                    setData({
                      ...data,
                      bell_schedule: { ...data.bell_schedule, late_threshold_minutes: Number(e.target.value) },
                    })
                  }
                  className="w-16 rounded-lg border border-[#E5E7EB] px-2 py-1 text-center font-semibold text-[#111827]"
                />{" "}
                min
              </div>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(data.bell_schedule.periods || []).map((p: any) => (
                <div key={p.period} className="rounded-[12px] border border-[#E5E7EB] p-3 flex items-center justify-between text-sm">
                  <span className="font-semibold text-[#1E3A2F]">{p.label}</span>
                  <span className="font-mono text-xs text-[#6B7280]">{p.start} – {p.end}</span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </PageTransition>
  );
}
