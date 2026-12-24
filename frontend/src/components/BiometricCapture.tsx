import React, { useEffect, useRef, useState } from "react";
import { Camera, Mic, Square, Upload } from "lucide-react";
import { startWavRecording, WavRecorder } from "../lib/audioWav";

export function CameraCapture({
  onCapture,
  buttonLabel = "Capture Frame",
  disabled = false,
}: {
  onCapture: (blob: Blob) => void;
  buttonLabel?: string;
  disabled?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setActive(false);
  };

  useEffect(() => () => stopCamera(), []);

  const startCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setActive(true);
    } catch (err: any) {
      setError(err?.message || "Camera access denied or unavailable.");
    }
  };

  const snap = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (blob) onCapture(blob);
      },
      "image/jpeg",
      0.9
    );
  };

  const onFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onCapture(file);
    e.target.value = "";
  };

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-[14px] border border-[#E5E7EB] bg-[#F5F5F2] aspect-video flex items-center justify-center">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover ${active ? "block" : "hidden"}`}
        />
        {!active && (
          <div className="text-center p-6">
            <Camera className="w-8 h-8 text-[#6B7280] mx-auto mb-2" />
            <p className="text-xs text-[#6B7280]">Start camera or upload an image frame</p>
          </div>
        )}
      </div>
      {error && <p className="text-xs text-[#B45309]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {!active ? (
          <button
            type="button"
            onClick={startCamera}
            disabled={disabled}
            className="ao-btn-secondary"
          >
            <Camera className="w-4 h-4" />
            Start Camera
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={snap}
              disabled={disabled}
              className="ao-btn-primary"
            >
              <Camera className="w-4 h-4" />
              {buttonLabel}
            </button>
            <button type="button" onClick={stopCamera} className="ao-btn-secondary">
              Stop
            </button>
          </>
        )}
        <label className="ao-btn-secondary cursor-pointer">
          <Upload className="w-4 h-4" />
          Upload Photo
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={onFilePick}
            disabled={disabled}
          />
        </label>
      </div>
    </div>
  );
}

export function VoiceWavCapture({
  onRecorded,
  recommendedSeconds = 3,
  disabled = false,
}: {
  onRecorded: (wavBlob: Blob) => void;
  recommendedSeconds?: number;
  disabled?: boolean;
}) {
  const recorderRef = useRef<WavRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      recorderRef.current?.cancel();
    };
  }, []);

  const start = async () => {
    setError(null);
    try {
      recorderRef.current = await startWavRecording(16000);
      setElapsed(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setElapsed((prev) => prev + 1);
      }, 1000);
    } catch (err: any) {
      setError(err?.message || "Microphone access denied or unavailable.");
    }
  };

  const stop = async () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    if (!recorderRef.current) return;
    const blob = await recorderRef.current.stop();
    recorderRef.current = null;
    onRecorded(blob);
  };

  const onFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onRecorded(file);
    e.target.value = "";
  };

  return (
    <div className="space-y-2.5">
      <div className="rounded-[12px] border border-[#E5E7EB] bg-[#F8F8F6] px-3.5 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              recording ? "bg-[#F5A46B] animate-pulse" : "bg-[#7DD8B0]"
            }`}
          />
          <span className="text-xs text-[#4B5563]">
            {recording
              ? `Recording PCM WAV (16 kHz mono)... ${elapsed}s / ~${recommendedSeconds}s`
              : `Speak for ~${recommendedSeconds}s — captured as PCM WAV (voiceprint only, no phrase transcription)`}
          </span>
        </div>
      </div>
      {error && <p className="text-xs text-[#B45309]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {!recording ? (
          <button
            type="button"
            onClick={start}
            disabled={disabled}
            className="ao-btn-primary"
          >
            <Mic className="w-4 h-4" />
            Record Voice
          </button>
        ) : (
          <button type="button" onClick={stop} className="ao-btn-warn">
            <Square className="w-4 h-4" />
            Stop & Use Sample
          </button>
        )}
        <label className="ao-btn-secondary cursor-pointer">
          <Upload className="w-4 h-4" />
          Upload WAV
          <input
            type="file"
            accept="audio/wav,.wav"
            className="hidden"
            onChange={onFilePick}
            disabled={disabled}
          />
        </label>
      </div>
    </div>
  );
}
