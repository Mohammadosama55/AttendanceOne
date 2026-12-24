import React, { useEffect, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { CheckCircle2, QrCode } from "lucide-react";
import { apiFetch } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ErrorBanner, PageTransition } from "../components/Motion";

export function CheckinPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const initialToken = params.get("token") || "";
  const [code, setCode] = useState(initialToken);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any>(null);

  const redeem = async (tok: string) => {
    if (!tok.trim()) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await apiFetch("/api/attendance/qr/redeem", {
        method: "POST",
        body: JSON.stringify({ code: tok.trim() }),
      });
      setResult(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (initialToken && user?.role === "student") {
      void redeem(initialToken);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialToken, user?.role]);

  return (
    <PageTransition className="max-w-[520px] mx-auto space-y-6">
      <section className="rounded-[16px] bg-[#1E3A2F] text-white p-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-[12px] bg-[#7DD8B0] text-[#1E3A2F] flex items-center justify-center">
            <QrCode className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Student QR Check-in</h1>
            <p className="text-xs text-[#D1FAE5]/80">One-time rotating token • 30s validity</p>
          </div>
        </div>
      </section>

      <div className="ao-card space-y-4">
        {user?.role !== "student" ? (
          <div className="text-sm text-[#4B5563] space-y-3">
            <p>Only logged-in students can redeem a session QR check-in token.</p>
            <Link to="/dashboard" className="ao-btn-primary inline-flex">
              Back to Dashboard
            </Link>
          </div>
        ) : (
          <>
            {error && <ErrorBanner message={error} />}
            {result && (
              <div className="rounded-[12px] bg-[#E3F7EE] border border-[#7DD8B0] p-4 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#1E5E3F] shrink-0 mt-0.5" />
                <div className="text-sm text-[#1E3A2F]">
                  <div className="font-semibold">{result.message}</div>
                  <div className="text-xs mt-0.5">
                    Status: {result.record?.status} • Method: {result.record?.method}
                  </div>
                </div>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void redeem(code);
              }}
              className="space-y-3"
            >
              <div>
                <label className="ao-label">Session QR Token</label>
                <input
                  className="ao-input font-mono text-xs"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Paste code from classroom QR URL"
                  required
                />
              </div>
              <button type="submit" disabled={busy} className="ao-btn-primary w-full">
                {busy ? "Verifying token..." : "Check In Present"}
              </button>
            </form>
          </>
        )}
      </div>
    </PageTransition>
  );
}
