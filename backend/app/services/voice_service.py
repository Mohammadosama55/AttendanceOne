"""Voice biometric engine: librosa (16 kHz mono) + speakeronnx + numpy cosine similarity.

Voice verification checks voiceprint only — NO spoken phrase transcription.
Never fakes scores. Reports available=False if librosa or speakeronnx cannot load.
"""

from __future__ import annotations

import importlib.util
import io
from typing import Any, Optional

import numpy as np
from fastapi import HTTPException, status

_VOICE_STATE: dict[str, Any] = {
    "checked": False,
    "available": False,
    "reason": "Voice verification backend not initialized.",
    "librosa_ok": False,
    "speakeronnx_ok": False,
    "extractor": None,
}

TARGET_SR = 16000


def _init_voice() -> dict[str, Any]:
    if _VOICE_STATE["checked"]:
        return _VOICE_STATE
    _VOICE_STATE["checked"] = True
    librosa_ok = False
    speaker_ok = False
    extractor = None
    errors: list[str] = []

    try:
        import librosa  # noqa: F401
        librosa_ok = True
    except Exception as exc:
        errors.append(f"librosa unavailable ({type(exc).__name__})")

    try:
        import speakeronnx  # type: ignore

        for attr in ("SpeakerEncoder", "SpeakerEmbedder", "Model", "extract_embedding"):
            if hasattr(speakeronnx, attr):
                obj = getattr(speakeronnx, attr)
                extractor = obj() if callable(obj) and attr != "extract_embedding" else obj
                speaker_ok = True
                break
        if not speaker_ok:
            # Store module itself so callers can inspect available functions
            extractor = speakeronnx
            speaker_ok = True
    except Exception as exc:
        errors.append(f"speakeronnx unavailable ({type(exc).__name__})")

    available = librosa_ok and speaker_ok
    _VOICE_STATE.update(
        {
            "available": available,
            "librosa_ok": librosa_ok,
            "speakeronnx_ok": speaker_ok,
            "extractor": extractor,
            "reason": "; ".join(errors) if errors else None,
        }
    )
    return _VOICE_STATE


def voice_engine_status() -> dict[str, Any]:
    """Non-blocking status check: never loads/downloads ONNX weights during read requests."""
    if _VOICE_STATE["checked"]:
        return {
            "available": bool(_VOICE_STATE["available"]),
            "librosa_available": bool(_VOICE_STATE["librosa_ok"]),
            "speakeronnx_available": bool(_VOICE_STATE["speakeronnx_ok"]),
            "engine": "librosa (16 kHz mono WAV) + speakeronnx",
            "note": "Voiceprint verification only — no spoken-phrase transcription (ASR).",
            "reason": _VOICE_STATE["reason"],
        }
    librosa_ok = importlib.util.find_spec("librosa") is not None
    speaker_ok = importlib.util.find_spec("speakeronnx") is not None
    errors = []
    if not librosa_ok:
        errors.append("librosa not installed")
    if not speaker_ok:
        errors.append("speakeronnx not installed")
    return {
        "available": librosa_ok and speaker_ok,
        "librosa_available": librosa_ok,
        "speakeronnx_available": speaker_ok,
        "engine": "librosa (16 kHz mono WAV) + speakeronnx",
        "note": "Voiceprint verification only — no spoken-phrase transcription (ASR).",
        "reason": "; ".join(errors) if errors else None,
    }


def extract_voice_embedding(audio_bytes: bytes) -> list[float]:
    """Load WAV audio via librosa at 16 kHz mono and compute speakeronnx embedding."""
    if len(audio_bytes) < 44 or audio_bytes[:4] != b"RIFF":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Unsupported audio format. librosa/soundfile cannot read MediaRecorder WebM/Opus; "
                "please upload PCM WAV recorded via WebAudio API."
            ),
        )

    st = _init_voice()
    if not st["available"]:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Voice verification unavailable ({st['reason']}).",
        )

    import librosa  # type: ignore

    extractor = st["extractor"]
    expected_sr = int(getattr(extractor, "sample_rate", TARGET_SR) or TARGET_SR)

    try:
        y, sr = librosa.load(io.BytesIO(audio_bytes), sr=expected_sr, mono=True)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not decode WAV audio: {exc}",
        )

    if y is None or len(y) < int(expected_sr * 0.8):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Audio clip is too short. Speak for at least 3 seconds (10 seconds for enrollment).",
        )

    # Trim leading/trailing silence so short check-in clips match enrollment embeddings cleanly
    try:
        trimmed, _ = librosa.effects.trim(y, top_db=28)
        if len(trimmed) >= int(expected_sr * 0.6):
            y = trimmed
    except Exception:
        pass

    y_f32 = np.asarray(y, dtype=np.float32)
    try:
        if hasattr(extractor, "embed"):
            # speakeronnx SpeakerEmbedder.embed(source) takes 1 argument: float32 array at sample_rate
            emb = extractor.embed(y_f32)
        elif hasattr(extractor, "extract"):
            emb = extractor.extract(y_f32)
        elif hasattr(extractor, "extract_embedding"):
            emb = extractor.extract_embedding(y_f32, sr)
        elif callable(extractor):
            emb = extractor(y_f32)
        else:
            raise RuntimeError("speakeronnx API entrypoint not recognized")
        vec = np.asarray(emb, dtype=np.float64).flatten()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Voice embedding extraction failed: {type(exc).__name__}: {exc}",
        )

    norm = np.linalg.norm(vec)
    if norm > 0:
        vec = vec / norm
    return [float(x) for x in vec.tolist()]


def cosine_similarity(a: list[float], b: list[float]) -> float:
    va = np.asarray(a, dtype=np.float64).flatten()
    vb = np.asarray(b, dtype=np.float64).flatten()
    if va.size == 0 or va.shape != vb.shape:
        return 0.0
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    if denom == 0.0:
        return 0.0
    return float(np.clip(np.dot(va, vb) / denom, -1.0, 1.0))


def match_voice_embedding(
    query_vec: list[float],
    candidates: list[dict[str, Any]],
    threshold: float = 0.50,
    return_best_score: bool = False,
) -> Optional[dict[str, Any]]:
    best: Optional[dict[str, Any]] = None
    best_sim = -1.0
    for cand in candidates:
        stored = cand.get("embedding")
        if not isinstance(stored, list):
            continue
        sim = cosine_similarity(query_vec, stored)
        if sim > best_sim:
            best_sim = sim
            best = cand
    if best is None:
        return None
    if best_sim < threshold:
        if return_best_score:
            return {
                "matched": False,
                "candidate": best,
                "confidence": round(max(0.0, best_sim), 4),
                "cosine_similarity": round(best_sim, 4),
            }
        return None
    return {
        "matched": True,
        "candidate": best,
        "confidence": round(max(0.0, best_sim), 4),
        "cosine_similarity": round(best_sim, 4),
    }
