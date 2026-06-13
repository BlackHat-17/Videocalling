"""
Whisper ASR client — processes raw PCM audio chunks into transcript segments.

Usage:
    from asr.whisper_client import whisper_client

    result = whisper_client.transcribe_chunk(pcm_bytes)
    # -> {"text": "...", "start_ms": 0, "end_ms": 5000, "confidence": 0.92}
"""

from __future__ import annotations

import logging
import os
import tempfile
import wave

from faster_whisper import WhisperModel

from config import settings

logger = logging.getLogger(__name__)


class WhisperClient:
    """
    Wraps Faster-Whisper for chunk transcription.

    Environment:
        WHISPER_MODEL=base|small|medium|large-v3
    """

    def __init__(self) -> None:
        model_size: str = settings.WHISPER_MODEL

        logger.info("Loading Faster-Whisper model: %s", model_size)

        try:
            self._model = WhisperModel(
                model_size,
                device="cpu",
                compute_type="int8",
            )

            logger.info(
                "Faster-Whisper model '%s' loaded successfully.",
                model_size,
            )

        except Exception as exc:
            logger.exception(
                "Failed to load Faster-Whisper model '%s'",
                model_size,
            )
            raise exc

    def transcribe_chunk(
        self,
        audio_bytes: bytes,
        sample_rate: int = 16000,
        channels: int = 1,
        sample_width: int = 2,
    ) -> dict:
        """
        Transcribe raw PCM audio bytes.

        Returns:
        {
            "text": str,
            "start_ms": int,
            "end_ms": int,
            "confidence": float
        }
        """

        if not audio_bytes:
            return {
                "text": "",
                "start_ms": 0,
                "end_ms": 0,
                "confidence": 0.0,
            }

        tmp_path: str | None = None

        try:
            with tempfile.NamedTemporaryFile(
                suffix=".wav",
                delete=False,
            ) as tmp_file:

                tmp_path = tmp_file.name

                with wave.open(tmp_file, "wb") as wav_file:
                    wav_file.setnchannels(channels)
                    wav_file.setsampwidth(sample_width)
                    wav_file.setframerate(sample_rate)
                    wav_file.writeframes(audio_bytes)

            segments_iter, info = self._model.transcribe(
                tmp_path,
                language="en",
                vad_filter=True,
                beam_size=5,
            )

            segments = list(segments_iter)

        except Exception as exc:
            logger.exception(
                "Faster-Whisper transcription failed: %s",
                exc,
            )

            return {
                "text": "",
                "start_ms": 0,
                "end_ms": 0,
                "confidence": 0.0,
            }

        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.unlink(tmp_path)
                except OSError as exc:
                    logger.warning(
                        "Could not delete temp file %s: %s",
                        tmp_path,
                        exc,
                    )

        if not segments:
            return {
                "text": "",
                "start_ms": 0,
                "end_ms": 0,
                "confidence": 0.0,
            }

        text = " ".join(
            segment.text.strip()
            for segment in segments
            if segment.text.strip()
        )

        start_ms = int(segments[0].start * 1000)
        end_ms = int(segments[-1].end * 1000)

        confidence = round(
            float(getattr(info, "language_probability", 0.9)),
            3,
        )

        return {
            "text": text,
            "start_ms": start_ms,
            "end_ms": end_ms,
            "confidence": confidence,
        }


# Singleton
whisper_client = WhisperClient()