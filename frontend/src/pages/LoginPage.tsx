import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  GraduationCap,
  KeyRound,
  Mic,
  ScanFace,
  Shield,
  Users,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { useAuth } from "../lib/auth";
import { CameraCapture, VoiceWavCapture } from "../components/BiometricCapture";
import { ErrorBanner, PageTransition } from "../components/Motion";

type RolePick = "student" | "teacher" | "admin";

const DEMO_ACCOUNTS: Record<RolePick, { email: string; label: string }> = {
  student: { email: "aarav.sharma@student.greenvalley.edu", label: "Aarav Sharma (9A-01 • Demo)" },
  teacher: { email: "elena.rodriguez@greenvalley.edu", label: "Elena Rodriguez (9A Homeroom • Demo)" },
  admin: { email: "admin@greenvalley.edu", label: "Claire Henderson (Principal • Demo)" },
};

const ROLE_CARDS: Array<{
  id: RolePick;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "student", title: "Student", desc: "QR check-in, personal history & consent", icon: GraduationCap },
  { id: "teacher", title: "Teacher", desc: "5-method class capture & rosters", icon: Users },
  { id: "admin", title: "Admin / Auditor", desc: "Reports, compliance audit & settings", icon: Shield },
];

export function LoginPage() {
  const { setUser } = useAuth();
  const navigate = useNavigate();

  const [role, setRole] = useState<RolePick | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<"role" | "email" | "auth">("role");
  const [lookupInfo, setLookupInfo] = useState<{
    exists: boolean;
    name?: string;
    has_face: boolean;
    has_voice: boolean;
    face_engine?: { available: boolean; reason?: string };
    voice_engine?: { available: boolean; reason?: string };
  } | null>(null);
  const [authMode, setAuthMode] = useState<"face" | "voice" | "password">("password");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickRole = (r: RolePick) => {
    setRole(r);
    setEmail(DEMO_ACCOUNTS[r].email);
    setError(null);
    setStep("email");
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const info = await apiFetch("/api/auth/lookup", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), role }),
      });
      setLookupInfo(info);
      if (info.has_face) {
        setAuthMode("face");
      } else if (info.has_voice) {
        setAuthMode("voice");
      } else {
        setAuthMode("password");
      }
      setStep("auth");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password, role }),
      });
      setUser(res.user);
      navigate("/dashboard");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleFaceLogin = async (blob: Blob) => {
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("email", email.trim());
      fd.append("image", blob, "login-face.jpg");
      const res = await apiFetch("/api/auth/login/face", {
        method: "POST",
        body: fd,
      });
      setUser(res.user);
      navigate("/dashboard");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleVoiceLogin = async (wav: Blob) => {
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("email", email.trim());
      fd.append("audio", wav, "login-voice.wav");
      const res = await apiFetch("/api/auth/login/voice", {
        method: "POST",
        body: fd,
      });
      setUser(res.user);
      navigate("/dashboard");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#EDEDEA] flex items-center justify-center p-4 md:p-8">
      <PageTransition className="w-full max-w-[920px] grid md:grid-cols-12 gap-6 items-stretch">
        {/* Left Dark Green School Banner */}
        <div className="md:col-span-5 rounded-[16px] bg-[#1E3A2F] text-white p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 mb-8">
              <div className="w-10 h-10 rounded-[12px] bg-[#7DD8B0] text-[#1E3A2F] font-bold flex items-center justify-center text-sm">
                A1
              </div>
              <div>
                <div className="font-semibold text-base leading-tight">AttendanceOne</div>
                <div className="text-xs text-[#A7F3D0]">Green Valley High School</div>
              </div>
            </div>
            <h1 className="text-2xl font-bold tracking-tight leading-snug">
              Five capture methods. One audit & consent ledger.
            </h1>
            <p className="text-sm text-[#D1FAE5]/85 mt-3 leading-relaxed">
              Manual roll call, rotating QR codes, face kiosk, voiceprint check-in, and group photo matching — backed by strict guardian consent gates.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-white/15 space-y-2 text-xs text-[#D1FAE5]/80">
            <div className="font-semibold text-[#7DD8B0] uppercase tracking-wider text-[11px]">
              Demo Accounts (Password: demo1234)
            </div>
            <div>Student: aarav.sharma@student.greenvalley.edu</div>
            <div>Teacher: elena.rodriguez@greenvalley.edu</div>
            <div>Admin: admin@greenvalley.edu</div>
            <div>Auditor: auditor@greenvalley.edu</div>
          </div>
        </div>

        {/* Right Interactive Auth Card */}
        <div className="md:col-span-7 ao-card flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-lg font-bold text-[#111827]">
                  {step === "role" && "Select your role"}
                  {step === "email" && `Sign in as ${role}`}
                  {step === "auth" && (lookupInfo?.name ? `Sign in — ${lookupInfo.name}` : "Verify your identity")}
                </h2>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  {step === "role" && "Choose your portal to continue"}
                  {step === "email" && "We check active biometric consent before offering face or voice"}
                  {step === "auth" && "Password login is always available as fallback"}
                </p>
              </div>
              {step !== "role" && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(step === "auth" ? "email" : "role");
                  }}
                  className="ao-btn-secondary !px-3 !py-1.5 text-xs"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              )}
            </div>

            {error && <div className="mb-4"><ErrorBanner message={error} /></div>}

            <AnimatePresence mode="wait">
              {step === "role" && (
                <motion.div
                  key="step-role"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25 }}
                  className="space-y-3"
                >
                  {ROLE_CARDS.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => pickRole(card.id)}
                        className="w-full text-left rounded-[14px] border border-[#E5E7EB] p-4 flex items-center gap-4 hover:border-[#1E3A2F] hover:bg-[#F7FAF8] hover:-translate-y-0.5 transition-all"
                      >
                        <div className="w-11 h-11 rounded-[12px] bg-[#E3F7EE] text-[#1E3A2F] flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-sm text-[#111827]">{card.title}</div>
                          <div className="text-xs text-[#6B7280] mt-0.5">{card.desc}</div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[#6B7280]" />
                      </button>
                    );
                  })}
                </motion.div>
              )}

              {step === "email" && (
                <motion.form
                  key="step-email"
                  onSubmit={handleLookup}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25 }}
                  className="space-y-4"
                >
                  <div>
                    <label htmlFor="login-email" className="ao-label">School Email</label>
                    <input
                      id="login-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="ao-input"
                      placeholder="name@greenvalley.edu"
                    />
                  </div>
                  <button type="submit" disabled={busy} className="ao-btn-primary w-full">
                    {busy ? "Checking enrollment..." : "Continue"}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </motion.form>
              )}

              {step === "auth" && (
                <motion.div
                  key="step-auth"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25 }}
                  className="space-y-4"
                >
                  {/* Method switcher */}
                  <div className="flex flex-wrap gap-2">
                    {lookupInfo?.has_face && (
                      <button
                        type="button"
                        onClick={() => setAuthMode("face")}
                        className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold flex items-center gap-1.5 border transition ${
                          authMode === "face"
                            ? "bg-[#1E3A2F] text-white border-[#1E3A2F]"
                            : "bg-white text-[#1E3A2F] border-[#E5E7EB]"
                        }`}
                      >
                        <ScanFace className="w-3.5 h-3.5" />
                        Face Login
                      </button>
                    )}
                    {lookupInfo?.has_voice && (
                      <button
                        type="button"
                        onClick={() => setAuthMode("voice")}
                        className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold flex items-center gap-1.5 border transition ${
                          authMode === "voice"
                            ? "bg-[#1E3A2F] text-white border-[#1E3A2F]"
                            : "bg-white text-[#1E3A2F] border-[#E5E7EB]"
                        }`}
                      >
                        <Mic className="w-3.5 h-3.5" />
                        Voice Login
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setAuthMode("password")}
                      className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold flex items-center gap-1.5 border transition ${
                        authMode === "password"
                          ? "bg-[#1E3A2F] text-white border-[#1E3A2F]"
                          : "bg-white text-[#1E3A2F] border-[#E5E7EB]"
                      }`}
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Password
                    </button>
                  </div>

                  {authMode === "face" && (
                    <div className="space-y-3">
                      {!lookupInfo?.face_engine?.available && (
                        <div className="rounded-[12px] bg-[#FEF0E6] border border-[#F5A46B] px-3.5 py-2.5 text-xs text-[#7C3A0E]">
                          Detection unavailable on this server ({lookupInfo?.face_engine?.reason || "model not loaded"}). Use password fallback below.
                        </div>
                      )}
                      <CameraCapture
                        onCapture={handleFaceLogin}
                        buttonLabel="Verify Face & Sign In"
                        disabled={busy || !lookupInfo?.face_engine?.available}
                      />
                    </div>
                  )}

                  {authMode === "voice" && (
                    <div className="space-y-3">
                      {!lookupInfo?.voice_engine?.available && (
                        <div className="rounded-[12px] bg-[#FEF0E6] border border-[#F5A46B] px-3.5 py-2.5 text-xs text-[#7C3A0E]">
                          Voice verification unavailable on this server. Use password fallback below.
                        </div>
                      )}
                      <p className="text-xs text-[#6B7280]">
                        Voice login verifies your voiceprint only — no spoken-phrase transcription is performed.
                      </p>
                      <VoiceWavCapture
                        onRecorded={handleVoiceLogin}
                        recommendedSeconds={3}
                        disabled={busy || !lookupInfo?.voice_engine?.available}
                      />
                    </div>
                  )}

                  {authMode === "password" && (
                    <form onSubmit={handlePasswordLogin} className="space-y-4">
                      <div>
                        <label htmlFor="login-password" className="ao-label">Password</label>
                        <input
                          id="login-password"
                          type="password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="ao-input"
                          placeholder="Enter password (demo1234 for demo)"
                        />
                      </div>
                      <button type="submit" disabled={busy} className="ao-btn-primary w-full">
                        {busy ? "Signing in..." : "Sign In"}
                      </button>
                    </form>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="mt-8 pt-4 border-t border-[#E5E7EB] flex items-center justify-between text-xs text-[#6B7280]">
            <span>New student at Green Valley High?</span>
            <Link to="/register" className="font-semibold text-[#1E3A2F] hover:underline">
              Create student account
            </Link>
          </div>
        </div>
      </PageTransition>
    </div>
  );
}
