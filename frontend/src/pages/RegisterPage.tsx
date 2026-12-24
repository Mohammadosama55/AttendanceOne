import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle2, Mic, ScanFace, ShieldCheck } from "lucide-react";
import { apiFetch } from "../lib/api";
import { useAuth } from "../lib/auth";
import { CameraCapture, VoiceWavCapture } from "../components/BiometricCapture";
import { ErrorBanner, PageTransition } from "../components/Motion";

interface ClassOpt {
  id: string;
  label: string;
  grade: number;
}

export function RegisterPage() {
  const { setUser } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [classes, setClasses] = useState<ClassOpt[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [classId, setClassId] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [password, setPassword] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [faceConsent, setFaceConsent] = useState(false);
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [faceCaptures, setFaceCaptures] = useState<Blob[]>([]);
  const [faceDone, setFaceDone] = useState(false);
  const [voiceDone, setVoiceDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ classes: ClassOpt[] }>("/api/classes")
      .then((d) => {
        setClasses(d.classes);
        if (d.classes.length) setClassId(d.classes[0].id);
      })
      .catch(() => {});
  }, []);

  const submitAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ name, email, password, class_id: classId, roll_no: rollNo }),
      });
      setUser(res.user);
      setStudentId(res.user.student_id);
      setStep(2);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveConsentStep = async () => {
    if (!studentId) return;
    if ((faceConsent || voiceConsent) && guardianName.trim().length < 2) {
      setError("Guardian name is required to grant biometric consent for minors.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (faceConsent) {
        await apiFetch("/api/consent/grant", {
          method: "POST",
          body: JSON.stringify({ student_id: studentId, biometric_type: "face", guardian_name: guardianName.trim() }),
        });
      }
      if (voiceConsent) {
        await apiFetch("/api/consent/grant", {
          method: "POST",
          body: JSON.stringify({ student_id: studentId, biometric_type: "voice", guardian_name: guardianName.trim() }),
        });
      }
      if (faceConsent) setStep(3);
      else if (voiceConsent) setStep(4);
      else navigate("/dashboard");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const enrollFace = async () => {
    if (!studentId || faceCaptures.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("student_id", studentId);
      faceCaptures.forEach((b, idx) => fd.append("images", b, `angle-${idx + 1}.jpg`));
      await apiFetch("/api/biometrics/face/enroll", { method: "POST", body: fd });
      setFaceDone(true);
      setStatusNote(`Face template saved (${faceCaptures.length} captures averaged into 128-d embedding).`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const enrollVoice = async (wav: Blob) => {
    if (!studentId) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("student_id", studentId);
      fd.append("audio", wav, "enroll-voice.wav");
      await apiFetch("/api/biometrics/voice/enroll", { method: "POST", body: fd });
      setVoiceDone(true);
      setStatusNote("Voiceprint embedding saved.");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const steps = ["Account", "Consent", "Face (optional)", "Voice (optional)"];

  return (
    <div className="min-h-screen bg-[#EDEDEA] flex items-center justify-center p-4 md:p-8">
      <PageTransition className="w-full max-w-[720px] ao-card">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-xl font-bold text-[#111827]">Student Registration</h1>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Biometrics are always optional. Password login is created first.
            </p>
          </div>
          <Link to="/login" className="text-xs font-semibold text-[#1E3A2F] hover:underline">
            Back to login
          </Link>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-4 gap-2 mb-6">
          {steps.map((label, i) => {
            const num = i + 1;
            const active = step === num;
            const done = step > num;
            return (
              <div key={label} className="space-y-1.5">
                <div
                  className={`h-1.5 rounded-full transition-colors ${
                    done ? "bg-[#7DD8B0]" : active ? "bg-[#1E3A2F]" : "bg-[#E5E7EB]"
                  }`}
                />
                <div className={`text-[11px] font-medium ${active ? "text-[#1E3A2F]" : "text-[#6B7280]"}`}>
                  {num}. {label}
                </div>
              </div>
            );
          })}
        </div>

        {error && <div className="mb-4"><ErrorBanner message={error} /></div>}
        {statusNote && (
          <div className="mb-4 rounded-[12px] bg-[#E3F7EE] border border-[#7DD8B0] px-3.5 py-2.5 text-xs font-medium text-[#1E3A2F] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusNote}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={submitAccount} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="ao-label">Full Name</label>
                <input className="ao-input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Riya Verma" />
              </div>
              <div>
                <label className="ao-label">Roll Number</label>
                <input className="ao-input" required value={rollNo} onChange={(e) => setRollNo(e.target.value)} placeholder="e.g. 9A-28" />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="ao-label">Class Section</label>
                <select className="ao-input" value={classId} onChange={(e) => setClassId(e.target.value)}>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>Grade {c.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="ao-label">School Email</label>
                <input className="ao-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="riya@student.greenvalley.edu" />
              </div>
            </div>
            <div>
              <label className="ao-label">Password (min 6 characters)</label>
              <input className="ao-input" type="password" minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Create a password" />
            </div>
            <button type="submit" disabled={busy} className="ao-btn-primary w-full">
              {busy ? "Creating account..." : "Create Account & Continue"}
            </button>
          </form>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="rounded-[14px] bg-[#F4F9F6] border border-[#7DD8B0]/60 p-4 flex gap-3">
              <ShieldCheck className="w-5 h-5 text-[#1E3A2F] shrink-0 mt-0.5" />
              <div className="text-xs text-[#1E3A2F] leading-relaxed">
                <strong>Biometric Consent Gate:</strong> AttendanceOne stores irreversible mathematical embeddings (128-d face vectors and speaker vectors) — never raw public photos. Minors require a parent or guardian name before any biometric step can run. You can withdraw consent anytime on <span className="font-semibold">/consent</span>.
              </div>
            </div>

            <div>
              <label className="ao-label">Parent / Guardian Full Name (required if enabling biometrics)</label>
              <input
                className="ao-input"
                value={guardianName}
                onChange={(e) => setGuardianName(e.target.value)}
                placeholder="e.g. Mrs. Meena Verma"
              />
            </div>

            <label className="flex items-start gap-3 rounded-[12px] border border-[#E5E7EB] p-3.5 cursor-pointer hover:bg-[#FAFAF8]">
              <input type="checkbox" checked={faceConsent} onChange={(e) => setFaceConsent(e.target.checked)} className="mt-0.5 accent-[#1E3A2F]" />
              <div className="text-sm">
                <div className="font-medium text-[#111827] flex items-center gap-1.5">
                  <ScanFace className="w-4 h-4 text-[#1E5E3F]" /> Opt in to Face Recognition
                </div>
                <div className="text-xs text-[#6B7280] mt-0.5">Allows face login, kiosk check-in, and group photo matching.</div>
              </div>
            </label>

            <label className="flex items-start gap-3 rounded-[12px] border border-[#E5E7EB] p-3.5 cursor-pointer hover:bg-[#FAFAF8]">
              <input type="checkbox" checked={voiceConsent} onChange={(e) => setVoiceConsent(e.target.checked)} className="mt-0.5 accent-[#1E3A2F]" />
              <div className="text-sm">
                <div className="font-medium text-[#111827] flex items-center gap-1.5">
                  <Mic className="w-4 h-4 text-[#1E5E3F]" /> Opt in to Voiceprint Verification
                </div>
                <div className="text-xs text-[#6B7280] mt-0.5">Verifies voiceprint only (no spoken-phrase transcription).</div>
              </div>
            </label>

            <div className="flex gap-2 justify-end pt-2">
              <button type="button" onClick={() => navigate("/dashboard")} className="ao-btn-secondary">
                Skip Biometrics
              </button>
              <button type="button" onClick={saveConsentStep} disabled={busy} className="ao-btn-primary">
                {busy ? "Saving..." : "Save Consent & Continue"}
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <p className="text-xs text-[#6B7280]">
              Capture 3 angles (front, slight left, slight right). We average the 128-d embeddings with numpy before storing.
            </p>
            <CameraCapture
              onCapture={(b) => setFaceCaptures((prev) => [...prev.slice(-2), b])}
              buttonLabel={`Capture Angle (${faceCaptures.length}/3)`}
              disabled={busy}
            />
            <div className="text-xs font-medium text-[#1E3A2F]">
              Captured frames: {faceCaptures.length} / 3
            </div>
            <div className="flex gap-2 justify-end">
              {faceCaptures.length > 0 && !faceDone && (
                <button type="button" onClick={enrollFace} disabled={busy} className="ao-btn-mint">
                  {busy ? "Encoding..." : "Save Averaged Template"}
                </button>
              )}
              <button
                type="button"
                onClick={() => (voiceConsent ? setStep(4) : navigate("/dashboard"))}
                className="ao-btn-primary"
              >
                {voiceConsent ? "Next: Voice" : "Finish to Dashboard"}
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <p className="text-xs text-[#6B7280]">
              Record ~10 seconds of natural speech. Captured as raw 16 kHz mono PCM WAV via WebAudio API for librosa + speakeronnx. Voiceprint only — no ASR transcription.
            </p>
            <VoiceWavCapture onRecorded={enrollVoice} recommendedSeconds={10} disabled={busy} />
            <div className="flex gap-2 justify-end pt-2">
              <button type="button" onClick={() => navigate("/dashboard")} className="ao-btn-primary">
                {voiceDone ? "Finish to Dashboard" : "Skip & Finish"}
              </button>
            </div>
          </div>
        )}
      </PageTransition>
    </div>
  );
}
