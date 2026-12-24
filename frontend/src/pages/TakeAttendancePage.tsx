import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  ClipboardList,
  ImagePlus,
  Lock,
  Mic,
  QrCode,
  RefreshCw,
  ScanFace,
  Save,
  ShieldAlert,
} from "lucide-react";
import { apiFetch, formatDateTime } from "../lib/api";
import { CameraCapture, VoiceWavCapture } from "../components/BiometricCapture";
import { CountUpNumber, ErrorBanner, PageTransition } from "../components/Motion";

type MethodTab = "manual" | "qr" | "face" | "voice" | "group_photo";
type StatusVal = "present" | "late" | "absent" | "excused";

export function TakeAttendancePage() {
  const [params] = useSearchParams();
  const [classes, setClasses] = useState<any[]>([]);
  const [classId, setClassId] = useState(params.get("class_id") || "");
  const [period, setPeriod] = useState(1);
  const [sessionState, setSessionState] = useState<any>(null);
  const [tab, setTab] = useState<MethodTab>("manual");
  const [drafts, setDrafts] = useState<Record<string, StatusVal>>({});
  const [dirty, setDirty] = useState(false);

  const [qrData, setQrData] = useState<any>(null);
  const [qrCountdown, setQrCountdown] = useState(0);
  const [kioskMatches, setKioskMatches] = useState<any[]>([]);
  const [kioskNote, setKioskNote] = useState<string | null>(null);
  const [voiceResult, setVoiceResult] = useState<any>(null);
  const [groupAnalysis, setGroupAnalysis] = useState<any>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Dirty-state warning on leave
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    apiFetch("/api/classes")
      .then((d) => {
        setClasses(d.classes);
        if (!classId && d.classes.length) setClassId(d.classes[0].id);
      })
      .catch((e) => setError(e.message));
  }, [classId]);

  const openSession = async () => {
    if (!classId) return;
    setBusy(true);
    setError(null);
    try {
      const data = await apiFetch("/api/attendance/sessions", {
        method: "POST",
        body: JSON.stringify({ class_id: classId, period }),
      });
      setSessionState(data);
      const initial: Record<string, StatusVal> = {};
      for (const r of data.roster) {
        if (r.record?.status) initial[r.id] = r.record.status;
      }
      setDrafts(initial);
      setDirty(false);
      setGroupAnalysis(null);
      setKioskMatches([]);
      setVoiceResult(null);
      setToast(`Session opened for Grade ${data.session.class_label} (Period ${period}).`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const refreshSession = useCallback(async () => {
    if (!sessionState?.session?.id) return;
    try {
      const data = await apiFetch(`/api/attendance/sessions/${sessionState.session.id}`);
      setSessionState(data);
    } catch {
      // ignore transient poll error
    }
  }, [sessionState?.session?.id]);

  // Mint rotating QR token every 30s while QR tab active
  const mintQr = useCallback(async () => {
    if (!sessionState?.session?.id || sessionState?.session?.closed_at) return;
    try {
      const data = await apiFetch(`/api/attendance/sessions/${sessionState.session.id}/qr`, {
        method: "POST",
      });
      setQrData(data);
      setQrCountdown(data.ttl_seconds || 30);
    } catch (err: any) {
      setError(err.message);
    }
  }, [sessionState?.session?.id, sessionState?.session?.closed_at]);

  useEffect(() => {
    if (tab !== "qr" || !sessionState?.session?.id || sessionState?.session?.closed_at) return;
    void mintQr();
    const tick = window.setInterval(() => {
      setQrCountdown((c) => {
        if (c <= 1) {
          void mintQr();
          return 30;
        }
        return c - 1;
      });
    }, 1000);
    const poll = window.setInterval(() => void refreshSession(), 4000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
  }, [tab, sessionState?.session?.id, sessionState?.session?.closed_at, mintQr, refreshSession]);

  const setStudentDraft = (studentId: string, val: StatusVal) => {
    setDrafts((prev) => ({ ...prev, [studentId]: val }));
    setDirty(true);
  };

  const saveManual = async () => {
    if (!sessionState?.session?.id) return;
    const entries = Object.entries(drafts).map(([student_id, status]) => ({
      student_id,
      status,
    }));
    if (entries.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const data = await apiFetch(`/api/attendance/sessions/${sessionState.session.id}/manual`, {
        method: "POST",
        body: JSON.stringify({ entries }),
      });
      setSessionState(data);
      setDirty(false);
      setToast(`Saved ${entries.length} manual attendance entries.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleFaceKiosk = async (blob: Blob) => {
    if (!sessionState?.session?.id) return;
    setBusy(true);
    setError(null);
    setKioskNote(null);
    try {
      const fd = new FormData();
      fd.append("image", blob, "kiosk.jpg");
      const res = await apiFetch(`/api/attendance/sessions/${sessionState.session.id}/face`, {
        method: "POST",
        body: fd,
      });
      setKioskMatches((prev) => [...res.matched, ...prev].slice(0, 12));
      setKioskNote(
        `Detected ${res.detected} face(s) • ${res.matched.length} matched • ${res.unknown_faces} unknown.`
      );
      if (res.session_state) setSessionState(res.session_state);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleVoiceCheckin = async (wav: Blob) => {
    if (!sessionState?.session?.id) return;
    setBusy(true);
    setError(null);
    setVoiceResult(null);
    try {
      const fd = new FormData();
      fd.append("audio", wav, "checkin.wav");
      const res = await apiFetch(`/api/attendance/sessions/${sessionState.session.id}/voice`, {
        method: "POST",
        body: fd,
      });
      setVoiceResult(res);
      if (res.session_state) setSessionState(res.session_state);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleGroupUpload = async (blob: Blob) => {
    if (!sessionState?.session?.id) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("image", blob, "group.jpg");
      const res = await apiFetch(`/api/attendance/sessions/${sessionState.session.id}/group-photo`, {
        method: "POST",
        body: fd,
      });
      setGroupAnalysis(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const commitGroupPhoto = async () => {
    if (!sessionState?.session?.id || !groupAnalysis) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch(
        `/api/attendance/sessions/${sessionState.session.id}/group-photo/commit`,
        {
          method: "POST",
          body: JSON.stringify({
            matches: groupAnalysis.matches.map((m: any) => ({
              student_id: m.student_id,
              confidence: m.confidence,
            })),
            duplicate_student_ids: groupAnalysis.duplicate_student_ids || [],
          }),
        }
      );
      setSessionState(res.session_state);
      setGroupAnalysis(null);
      setToast(
        `Committed group photo: ${res.marked} marked present, ${res.duplicate_suppressed} duplicate(s) suppressed.`
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const closeSession = async () => {
    if (!sessionState?.session?.id) return;
    setBusy(true);
    setError(null);
    try {
      const data = await apiFetch(`/api/attendance/sessions/${sessionState.session.id}/close`, {
        method: "POST",
      });
      setSessionState(data);
      setDirty(false);
      setToast("Session closed. Unmarked students were recorded as absent and logged.");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const tabs: Array<{ id: MethodTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "manual", label: "Manual", icon: ClipboardList },
    { id: "qr", label: "QR Check-in", icon: QrCode },
    { id: "face", label: "Face Kiosk", icon: ScanFace },
    { id: "voice", label: "Voice", icon: Mic },
    { id: "group_photo", label: "Group Photo", icon: ImagePlus },
  ];

  const isClosed = Boolean(sessionState?.session?.closed_at);

  return (
    <PageTransition className="space-y-6">
      {/* Header & Session Picker */}
      <section className="rounded-[16px] bg-[#1E3A2F] text-white p-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="text-[12px] text-[#7DD8B0] font-medium uppercase tracking-wider">
            Live Class Capture
          </div>
          <h1 className="text-2xl font-bold mt-1">Take Attendance</h1>
          <p className="text-sm text-[#D1FAE5]/80 mt-1">
            Mix manual, QR, face, voice, and group photo in the same session. One record per student enforced.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="block text-[11px] text-[#A7F3D0] mb-1">Class Section</label>
            <select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="rounded-[10px] bg-white/15 border border-white/25 text-white px-3 py-2 text-sm [&>option]:text-[#111827]"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  Grade {c.label} ({c.student_count})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[#A7F3D0] mb-1">Period</label>
            <select
              value={period}
              onChange={(e) => setPeriod(Number(e.target.value))}
              className="rounded-[10px] bg-white/15 border border-white/25 text-white px-3 py-2 text-sm [&>option]:text-[#111827]"
            >
              {[1, 2, 3, 4, 5, 6].map((p) => (
                <option key={p} value={p}>Period {p}</option>
              ))}
            </select>
          </div>
          <button type="button" onClick={openSession} disabled={busy} className="ao-btn-mint">
            {sessionState ? "Switch / Reload Session" : "Open Session"}
          </button>
        </div>
      </section>

      {error && <ErrorBanner message={error} />}
      {toast && (
        <div className="rounded-[12px] bg-[#E3F7EE] border border-[#7DD8B0] px-4 py-2.5 text-sm text-[#1E3A2F] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {toast}
        </div>
      )}

      {!sessionState ? (
        <div className="ao-card text-center py-12">
          <ClipboardList className="w-10 h-10 text-[#1E5E3F] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-[#111827]">Open a class session to begin</h2>
          <p className="text-sm text-[#6B7280] mt-1">
            Select a grade section and period above, then click Open Session.
          </p>
        </div>
      ) : (
        <>
          {/* Running Tally */}
          <section className="ao-card flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <div className="text-[11px] text-[#6B7280]">Section</div>
                <div className="text-lg font-bold text-[#111827]">
                  Grade {sessionState.session.class_label} • P{sessionState.session.period}
                </div>
              </div>
              <div className="flex items-center gap-4 text-sm">
                <span className="font-semibold text-[#1E5E3F]">
                  <CountUpNumber value={sessionState.tally.present} duration={0.6} /> Present
                </span>
                <span className="font-semibold text-[#B45309]">
                  <CountUpNumber value={sessionState.tally.late} duration={0.6} /> Late
                </span>
                <span className="font-semibold text-[#9A3412]">
                  <CountUpNumber value={sessionState.tally.absent} duration={0.6} /> Absent
                </span>
                <span className="font-semibold text-[#4B5563]">
                  <CountUpNumber value={sessionState.tally.unmarked} duration={0.6} /> Unmarked
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {dirty && (
                <span className="rounded-full bg-[#FEF0E6] text-[#9A3412] px-3 py-1 text-xs font-medium">
                  Unsaved changes
                </span>
              )}
              {isClosed ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E5E7EB] text-[#374151] px-3 py-1.5 text-xs font-semibold">
                  <Lock className="w-3.5 h-3.5" />
                  Session Closed
                </span>
              ) : (
                <button type="button" onClick={closeSession} disabled={busy} className="ao-btn-secondary">
                  <Lock className="w-4 h-4" />
                  Close Session
                </button>
              )}
            </div>
          </section>

          {/* 5-Method Switcher */}
          <div className="flex flex-wrap gap-2">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`relative px-4 py-2.5 rounded-[12px] text-sm font-medium flex items-center gap-2 border transition ${
                    active
                      ? "text-white border-[#1E3A2F]"
                      : "bg-white text-[#1E3A2F] border-[#E5E7EB] hover:bg-[#F5F5F3]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="capture-tab-pill"
                      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 rounded-[12px] bg-[#1E3A2F]"
                    />
                  )}
                  <Icon className="relative z-10 w-4 h-4" />
                  <span className="relative z-10">{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Active Capture Panel */}
          <>
            {tab === "manual" && (
              <motion.section
                key="tab-manual"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                className="ao-card !p-0 overflow-hidden"
              >
                <div className="px-6 py-4 border-b border-[#E5E7EB] flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#111827]">
                    Manual Roll Call ({sessionState.roster.length} students)
                  </h2>
                  <button
                    type="button"
                    onClick={saveManual}
                    disabled={busy || !dirty || isClosed}
                    className="ao-btn-primary !py-2"
                  >
                    <Save className="w-4 h-4" />
                    Save Changes
                  </button>
                </div>
                <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr>
                        <th className="ao-th">Roll</th>
                        <th className="ao-th">Student</th>
                        <th className="ao-th">Recorded Via</th>
                        <th className="ao-th text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sessionState.roster.map((st: any) => {
                        const current = drafts[st.id] || st.record?.status || "";
                        return (
                          <tr key={st.id} className="hover:bg-[#FAFAF8]">
                            <td className="ao-td font-mono text-xs text-[#6B7280]">{st.roll_no}</td>
                            <td className="ao-td font-medium">{st.name}</td>
                            <td className="ao-td text-xs text-[#6B7280]">
                              {st.record ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#E3F7EE] text-[#1E5E3F] px-2.5 py-0.5 font-medium">
                                  {st.record.method}
                                  {st.record.confidence != null
                                    ? ` (${Math.round(st.record.confidence * 100)}%)`
                                    : ""}
                                </span>
                              ) : (
                                "Unmarked"
                              )}
                            </td>
                            <td className="ao-td text-right">
                              <div className="inline-flex rounded-[10px] border border-[#E5E7EB] p-0.5 bg-[#F7F7F5]">
                                {(["present", "late", "absent", "excused"] as StatusVal[]).map((sv) => {
                                  const sel = current === sv;
                                  const cls =
                                    sv === "present"
                                      ? "bg-[#1E5E3F] text-white"
                                      : sv === "late"
                                      ? "bg-[#F5A46B] text-[#1E3A2F]"
                                      : sv === "absent"
                                      ? "bg-[#DC2626] text-white"
                                      : "bg-[#6B7280] text-white";
                                  return (
                                    <button
                                      key={sv}
                                      type="button"
                                      disabled={isClosed}
                                      onClick={() => setStudentDraft(st.id, sv)}
                                      className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium capitalize transition ${
                                        sel ? cls : "text-[#4B5563] hover:text-[#111827]"
                                      }`}
                                    >
                                      {sv}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </motion.section>
            )}

            {tab === "qr" && (
              <motion.section
                key="tab-qr"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                className="grid md:grid-cols-12 gap-6"
              >
                <div className="md:col-span-5 ao-card flex flex-col items-center text-center">
                  <div className="text-sm font-semibold text-[#111827]">Rotating Session QR</div>
                  <div className="text-xs text-[#6B7280] mt-1">
                    Refreshes every 30s • Rendered server-side with segno
                  </div>
                  <div className="my-5 p-4 rounded-[16px] border border-[#E5E7EB] bg-white">
                    {qrData?.qr_png_base64 ? (
                      <img
                        src={`data:image/png;base64,${qrData.qr_png_base64}`}
                        alt="Attendance session QR code"
                        className="w-56 h-56"
                      />
                    ) : (
                      <div className="w-56 h-56 flex items-center justify-center text-xs text-[#6B7280]">
                        {qrData?.segno_available === false ? "segno unavailable" : "Generating QR..."}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="rounded-full bg-[#E3F7EE] text-[#1E3A2F] px-3 py-1 font-semibold">
                      Rotates in {qrCountdown}s
                    </span>
                    <button type="button" onClick={mintQr} className="ao-btn-secondary !py-1.5 !px-3 text-xs">
                      <RefreshCw className="w-3.5 h-3.5" />
                      Rotate Now
                    </button>
                  </div>
                </div>

                <div className="md:col-span-7 ao-card">
                  <h2 className="text-sm font-semibold text-[#111827] mb-3">
                    Live QR Scanned Feed ({sessionState.qr_feed?.length || 0})
                  </h2>
                  {(!sessionState.qr_feed || sessionState.qr_feed.length === 0) ? (
                    <p className="text-xs text-[#6B7280] py-8 text-center">
                      Waiting for students to scan the code and redeem on /checkin...
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#E5E7EB]">
                      <AnimatePresence initial={false}>
                        {sessionState.qr_feed.map((entry: any) => (
                          <motion.li
                            key={entry.student_id}
                            initial={{ opacity: 0, x: -12 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ duration: 0.3 }}
                            className="py-3 flex items-center justify-between"
                          >
                            <div>
                              <div className="text-sm font-medium text-[#111827]">{entry.student_name}</div>
                              <div className="text-xs text-[#6B7280]">{entry.roll_no}</div>
                            </div>
                            <span className="text-xs font-medium text-[#1E5E3F]">
                              {formatDateTime(entry.marked_at)}
                            </span>
                          </motion.li>
                        ))}
                      </AnimatePresence>
                    </ul>
                  )}
                </div>
              </motion.section>
            )}

            {tab === "face" && (
              <motion.section
                key="tab-face"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                className="grid md:grid-cols-12 gap-6"
              >
                <div className="md:col-span-7 ao-card space-y-3">
                  {!sessionState.engines?.face?.available && (
                    <div className="rounded-[12px] bg-[#FEF0E6] border border-[#F5A46B] px-3.5 py-2.5 text-xs text-[#7C3A0E] flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>
                        Detection unavailable on server ({sessionState.engines?.face?.reason}). We never fake matches or confidence scores.
                      </span>
                    </div>
                  )}
                  <CameraCapture
                    onCapture={handleFaceKiosk}
                    buttonLabel="Scan Face Frame"
                    disabled={busy || isClosed || !sessionState.engines?.face?.available}
                  />
                  {kioskNote && <div className="text-xs font-medium text-[#1E3A2F]">{kioskNote}</div>}
                </div>
                <div className="md:col-span-5 ao-card">
                  <h2 className="text-sm font-semibold text-[#111827] mb-3">Recognized Tiles</h2>
                  {kioskMatches.length === 0 ? (
                    <p className="text-xs text-[#6B7280] py-8 text-center">
                      Captured matches flip to Present here with real cosine confidence %.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {kioskMatches.map((m, idx) => (
                        <motion.div
                          key={`${m.student_id}-${idx}`}
                          initial={{ opacity: 0, scale: 0.94 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className="rounded-[12px] bg-[#E3F7EE] border border-[#7DD8B0] p-3 flex items-center justify-between"
                        >
                          <div>
                            <div className="text-sm font-semibold text-[#1E3A2F]">{m.name}</div>
                            <div className="text-[11px] text-[#1E5E3F]">
                              {m.roll_no} {m.duplicate_suppressed ? "• duplicate suppressed" : ""}
                            </div>
                          </div>
                          <span className="text-xs font-bold text-[#1E3A2F]">
                            {Math.round(m.confidence * 100)}%
                          </span>
                        </motion.div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.section>
            )}

            {tab === "voice" && (
              <motion.section
                key="tab-voice"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                className="ao-card space-y-4 max-w-[720px]"
              >
                {!sessionState.engines?.voice?.available && (
                  <div className="rounded-[12px] bg-[#FEF0E6] border border-[#F5A46B] px-3.5 py-2.5 text-xs text-[#7C3A0E] flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>Voice verification unavailable ({sessionState.engines?.voice?.reason}).</span>
                  </div>
                )}
                <p className="text-xs text-[#6B7280]">
                  Verifies voiceprint only against consented students in Grade {sessionState.session.class_label} — no spoken-phrase transcription (ASR). Recorded client-side as PCM WAV via WebAudio API.
                </p>
                <VoiceWavCapture
                  onRecorded={handleVoiceCheckin}
                  recommendedSeconds={3}
                  disabled={busy || isClosed || !sessionState.engines?.voice?.available}
                />
                {voiceResult?.matched && (
                  <div className="rounded-[12px] bg-[#E3F7EE] border border-[#7DD8B0] p-4 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-sm text-[#1E3A2F]">{voiceResult.matched.name}</div>
                      <div className="text-xs text-[#1E5E3F]">
                        {voiceResult.matched.roll_no} • threshold {voiceResult.threshold_used}
                      </div>
                    </div>
                    <div className="text-sm font-bold text-[#1E3A2F]">
                      {Math.round(voiceResult.matched.confidence * 100)}%
                    </div>
                  </div>
                )}
              </motion.section>
            )}

            {tab === "group_photo" && (
              <motion.section
                key="tab-group"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                className="ao-card space-y-4"
              >
                {!sessionState.engines?.face?.available && (
                  <div className="rounded-[12px] bg-[#FEF0E6] border border-[#F5A46B] px-3.5 py-2.5 text-xs text-[#7C3A0E] flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>Group photo detection unavailable ({sessionState.engines?.face?.reason}).</span>
                  </div>
                )}
                <p className="text-xs text-[#6B7280]">
                  Upload or capture one classroom photo. Review detected matches and any duplicates before committing to the session.
                </p>
                <CameraCapture
                  onCapture={handleGroupUpload}
                  buttonLabel="Analyze Group Photo"
                  disabled={busy || isClosed || !sessionState.engines?.face?.available}
                />
                {groupAnalysis && (
                  <div className="rounded-[14px] border border-[#E5E7EB] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-semibold text-[#111827]">
                        Detected {groupAnalysis.total_faces_detected} face(s) • {groupAnalysis.matches.length} matched • {groupAnalysis.unknown_faces.length} unknown
                      </div>
                      <button type="button" onClick={commitGroupPhoto} disabled={busy} className="ao-btn-mint">
                        Commit Matches
                      </button>
                    </div>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {groupAnalysis.matches.map((m: any) => (
                        <div key={m.student_id} className="rounded-[10px] border border-[#7DD8B0] bg-[#E3F7EE] p-3 text-xs">
                          <div className="font-semibold text-[#1E3A2F]">{m.name} ({m.roll_no})</div>
                          <div className="text-[#1E5E3F] mt-0.5">
                            Confidence: {Math.round(m.confidence * 100)}%
                            {m.already_marked_method ? ` • Already via ${m.already_marked_method} (will suppress)` : ""}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </motion.section>
            )}
          </>
        </>
      )}
    </PageTransition>
  );
}
