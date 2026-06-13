"""
AI Copilot Service — FastAPI entry point.

Exposes:
  GET  /health            — liveness probe
  GET  /                  — service info
  GET  /metrics           — Prometheus metrics (via instrumentator)
  POST /api/kb/ingest     — admin: ingest a document into the RAG knowledge base
  WS   /ws/asr            — raw PCM audio in → Whisper transcription out
  WS   /ws/copilot/{id}   — real-time AI suggestions for agent dashboard
"""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

import psycopg2
import structlog
from fastapi import FastAPI, File, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from prometheus_fastapi_instrumentator import Instrumentator
from pydantic import BaseModel

from asr.whisper_client import whisper_client
from config import settings
from rag.document_ingestion import ingest_file_bytes
from tools.knowledge_tool import KnowledgeSearchTool
from tools.registry import tool_registry
from tools.session_tool import SessionTool
from tools.network_tool import NetworkTool
from tools.ticket_tool import TicketTool
from tools.recording_tool import RecordingTool
from tools.crm_tool import CRMTool
from tools.vision_tool import VisionTool
from orchestrator.orchestrator import orchestrator
from agents.support_agent import support_agent
from agents.vision_agent import vision_agent
from agents.network_agent import network_quality_agent
from agents.ticketing_agent import ticketing_agent
from agents.escalation_agent import escalation_agent
from agents.summary_agent import summary_agent

logger = structlog.get_logger()
_pg_logger = logging.getLogger(__name__)

# ── App setup ────────────────────────────────────────────────────────────

app = FastAPI(
    title="Video Support AI Service",
    version="1.0.0",
    description="Multi-agent AI Copilot for real-time video support sessions",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Prometheus metrics
Instrumentator().instrument(app).expose(app)


# ── Startup: register MCP tools ─────────────────────────────────────────

@app.on_event("startup")
async def register_tools() -> None:
    """Register all MCP tools and agents into their singletons at startup."""
    # MCP tools
    tool_registry.register(SessionTool())
    tool_registry.register(NetworkTool())
    tool_registry.register(TicketTool())
    tool_registry.register(RecordingTool())
    tool_registry.register(CRMTool())
    tool_registry.register(KnowledgeSearchTool())
    logger.info("All MCP tools registered: %s", [t["name"] for t in tool_registry.get_definitions()])

    # VisionTool in MCP registry
    tool_registry.register(VisionTool())

    # Agents — register with the orchestrator so it can dispatch them
    orchestrator.register_agent("support_agent", support_agent)
    orchestrator.register_agent("vision_agent", vision_agent)
    orchestrator.register_agent("network_agent", network_quality_agent)
    orchestrator.register_agent("ticketing_agent", ticketing_agent)
    orchestrator.register_agent("escalation_agent", escalation_agent)
    orchestrator.register_agent("summary_agent", summary_agent)
    logger.info(
        "Orchestrator agents registered: support_agent, vision_agent, network_agent, "
        "ticketing_agent, escalation_agent, summary_agent"
    )


# ── Database helper ──────────────────────────────────────────────────────

def _get_db_connection() -> "psycopg2.connection":
    """Return a new psycopg2 connection using DATABASE_URL from settings."""
    return psycopg2.connect(settings.DATABASE_URL)


def _persist_transcript(
    session_id: str,
    text: str,
    start_ms: int,
    end_ms: int,
    confidence: float,
) -> None:
    """Insert a transcript segment into the session_transcripts table."""
    sql = """
        INSERT INTO session_transcripts
            (session_id, text, start_time_ms, end_time_ms, confidence)
        VALUES
            (%s, %s, %s, %s, %s)
    """
    try:
        conn = _get_db_connection()
        with conn:
            with conn.cursor() as cur:
                cur.execute(sql, (session_id, text, start_ms, end_ms, confidence))
        conn.close()
    except Exception as exc:  # noqa: BLE001
        _pg_logger.error("Failed to persist transcript segment: %s", exc, exc_info=True)


# ── HTTP routes ──────────────────────────────────────────────────────────

@app.get("/health")
async def health() -> dict[str, Any]:
    return {"status": "ok", "service": "ai-service"}


@app.get("/")
async def root() -> dict[str, Any]:
    return {"message": "AI Copilot Service", "version": "1.0.0"}


# ── MCP Tool Registry ─────────────────────────────────────────────────────

@app.get("/api/tools/registry")
async def get_tool_registry() -> dict[str, Any]:
    """Return definitions for all registered MCP tools.

    Used by agents and developer tooling for introspection (Requirement 18.7).
    """
    return {"tools": tool_registry.get_definitions()}


# ── Knowledge Base Ingestion ──────────────────────────────────────────────

@app.post("/api/kb/ingest")
async def kb_ingest(file: UploadFile = File(...)) -> dict[str, Any]:
    """Admin endpoint: ingest an uploaded document into the RAG knowledge base.

    Accepts: PDF, DOCX, TXT, CSV, LOG, and other text-like files.

    Returns:
        {doc_id: str, filename: str, message: str}

    Requirement 12.7 — support ingestion of new documents via admin API,
    automatically chunking and embedding them into the vector store.
    """
    if not file.filename:
        raise HTTPException(status_code=400, detail="No filename provided")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    loop = asyncio.get_event_loop()
    try:
        doc_id = await loop.run_in_executor(
            None,
            ingest_file_bytes,
            content,
            file.filename,
            None,  # auto-generate doc_id
        )
    except Exception as exc:
        _pg_logger.error("KB ingestion failed for %s: %s", file.filename, exc, exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to ingest document: {exc}",
        )

    logger.info("kb_ingest: ingested %s → doc_id=%s", file.filename, doc_id)
    return {
        "doc_id": doc_id,
        "filename": file.filename,
        "message": "Document ingested successfully into the knowledge base.",
    }


# ── Frame Capture / Vision Pipeline ──────────────────────────────────────

class CaptureFrameRequest(BaseModel):
    sessionId: str
    participantId: str | None = None
    frameData: str  # base64-encoded image


def _persist_vision_capture(
    session_id: str,
    participant_id: str | None,
    detected_objects: list,
    detected_faults: list,
    confidence: float,
    interpretation: str,
    minio_key: str | None,
) -> None:
    """Insert a vision capture record into the vision_captures table."""
    sql = """
        INSERT INTO vision_captures
            (session_id, participant_id, detected_objects, detected_faults,
             confidence, interpretation, minio_key)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
    """
    import json as _json
    try:
        conn = _get_db_connection()
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    sql,
                    (
                        session_id,
                        participant_id,
                        _json.dumps(detected_objects),
                        _json.dumps(detected_faults),
                        confidence,
                        interpretation,
                        minio_key,
                    ),
                )
        conn.close()
    except Exception as exc:  # noqa: BLE001
        _pg_logger.error("Failed to persist vision capture: %s", exc, exc_info=True)


def _store_frame_minio(session_id: str, frame_data_b64: str) -> str | None:
    """Upload the raw frame to MinIO and return the object key.

    Returns ``None`` and logs a warning when MinIO is unavailable —
    the vision pipeline still proceeds without storage.
    """
    try:
        import base64
        import io
        import uuid
        from minio import Minio  # type: ignore[import]
        from minio.error import S3Error  # type: ignore[import]

        client = Minio(
            settings.MINIO_ENDPOINT,
            access_key=settings.MINIO_ACCESS_KEY,
            secret_key=settings.MINIO_SECRET_KEY,
            secure=False,
        )
        bucket = "vision-captures"
        if not client.bucket_exists(bucket):
            client.make_bucket(bucket)

        frame_bytes = base64.b64decode(frame_data_b64)
        key = f"{session_id}/{uuid.uuid4()}.jpg"
        client.put_object(
            bucket,
            key,
            io.BytesIO(frame_bytes),
            length=len(frame_bytes),
            content_type="image/jpeg",
        )
        return key
    except Exception as exc:  # noqa: BLE001
        _pg_logger.warning("MinIO frame upload skipped (unavailable): %s", exc)
        return None


@app.post("/api/ai/capture-frame")
async def capture_frame(body: CaptureFrameRequest) -> dict[str, Any]:
    """Trigger the vision pipeline for a captured video frame.

    Accepts a base64-encoded image, runs it through the VisionAgent,
    persists the result to ``vision_captures``, attempts to store the raw
    frame in MinIO (log-only on failure), and returns the analysis.

    Requirement 11.3 — frame capture endpoint integrated with vision pipeline.
    """
    session_id = body.sessionId
    participant_id = body.participantId
    frame_data = body.frameData

    if not frame_data:
        raise HTTPException(status_code=400, detail="frameData must not be empty")

    # Run the vision pipeline
    try:
        analysis = await vision_agent.analyze(frame_data, session_id, participant_id)
    except Exception as exc:
        _pg_logger.error(
            "Vision pipeline error (session=%s): %s", session_id, exc, exc_info=True
        )
        raise HTTPException(status_code=500, detail=f"Vision pipeline failed: {exc}")

    # Persist frame to MinIO (best-effort — failure does not abort the request)
    loop = asyncio.get_event_loop()
    minio_key: str | None = await loop.run_in_executor(
        None, _store_frame_minio, session_id, frame_data
    )

    # Persist analysis to vision_captures table (best-effort)
    await loop.run_in_executor(
        None,
        _persist_vision_capture,
        session_id,
        participant_id,
        analysis.get("detected_objects", []),
        analysis.get("detected_faults", []),
        analysis.get("confidence", 0.0),
        analysis.get("interpretation", ""),
        minio_key,
    )

    logger.info(
        "capture_frame: session=%s objects=%d faults=%d confidence=%.2f minio_key=%s",
        session_id,
        len(analysis.get("detected_objects", [])),
        len(analysis.get("detected_faults", [])),
        analysis.get("confidence", 0.0),
        minio_key,
    )

    return {
        "sessionId": session_id,
        "participantId": participant_id,
        "minioKey": minio_key,
        **analysis,
    }


# ── Network Quality Stats ─────────────────────────────────────────────────

class NetworkStatsRequest(BaseModel):
    sessionId: str
    participantId: str | None = None
    stats: dict


@app.post("/api/ai/network-stats")
async def network_stats_endpoint(body: NetworkStatsRequest) -> dict[str, Any]:
    """Receive WebRTC stats from the signaling server and run network quality analysis.

    Runs the NetworkQualityAgent which:
      - Computes a quality score from packet_loss, rtt, jitter, bitrate
      - Applies the decision table to recommend a quality profile
      - Uses LLaMA 3.2 3B for borderline cases (score 40–70)
      - Persists to network_quality_events with a 30s per-participant cooldown
      - Returns {profile, reason, score, confidence, cooldown_active}

    Requirement 15 — network quality agent endpoint.
    """
    result = await network_quality_agent.run(
        {"stats": body.stats, "participantId": body.participantId},
        body.sessionId,
    )
    return result


# ── Post-Session Summary ─────────────────────────────────────────────────

@app.post("/api/ai/summarize/{session_id}")
async def summarize_session(session_id: str) -> dict[str, Any]:
    """Trigger post-session summary generation for *session_id*.

    Called fire-and-forget from the signaling server's ``session:end`` handler
    once all participants have been notified.  The summary is generated
    asynchronously by ``SummaryAgent`` and persisted to ``session_summaries``.

    Returns:
        The generated summary dict or an error description.

    Requirement 14 — session summary agent trigger endpoint.
    """
    try:
        result = await summary_agent.generate(session_id)
        logger.info(
            "summarize_session: generated summary for session=%s sentiment=%s",
            session_id,
            result.get("customer_sentiment", "unknown"),
        )
        return result
    except Exception as exc:  # noqa: BLE001
        _pg_logger.error(
            "summarize_session: failed for session=%s: %s", session_id, exc, exc_info=True
        )
        raise HTTPException(status_code=500, detail=f"Summary generation failed: {exc}")


# ── WebSocket: ASR ───────────────────────────────────────────────────────

# Size of each audio chunk the endpoint accumulates before transcribing.
# At 16 kHz / 16-bit mono, 5 s of audio ≈ 160 000 bytes.
_CHUNK_BYTES = 16_000 * 2 * 5  # sample_rate * sample_width * seconds


@app.websocket("/ws/asr")
async def ws_asr(websocket: WebSocket) -> None:
    """WebSocket endpoint for real-time Automatic Speech Recognition.

    Protocol:
        Client → Server : raw 16-bit mono PCM audio bytes (streamed)
                          The first message may optionally be a JSON object:
                          ``{"session_id": "<uuid>", "sample_rate": 16000}``
        Server → Client : JSON ``transcript_update`` events, e.g.
                          ``{"event": "transcript_update",
                             "text": "...",
                             "start_ms": 0, "end_ms": 5000,
                             "confidence": 0.93}``
    """
    await websocket.accept()
    logger.info("ASR WebSocket connection opened")

    session_id: str = "unknown"
    buffer = bytearray()

    try:
        while True:
            try:
                data = await asyncio.wait_for(websocket.receive(), timeout=30.0)
            except asyncio.TimeoutError:
                # Send a keepalive ping and wait again
                await websocket.send_text(json.dumps({"event": "ping"}))
                continue

            # Disconnection frame
            if data.get("type") == "websocket.disconnect":
                break

            # Text frame — treat as control / metadata JSON
            if "text" in data:
                try:
                    meta = json.loads(data["text"])
                    if "session_id" in meta:
                        session_id = meta["session_id"]
                        logger.info("ASR session_id set to %s", session_id)
                except (json.JSONDecodeError, TypeError):
                    pass
                continue

            # Binary frame — accumulate PCM bytes
            if "bytes" in data and data["bytes"]:
                buffer.extend(data["bytes"])

                # Process when we have a full 5-second chunk
                while len(buffer) >= _CHUNK_BYTES:
                    chunk, buffer = bytes(buffer[:_CHUNK_BYTES]), buffer[_CHUNK_BYTES:]

                    # Run blocking Whisper call in a thread pool so we don't
                    # block the event loop.
                    loop = asyncio.get_event_loop()
                    segment: dict = await loop.run_in_executor(
                        None, whisper_client.transcribe_chunk, chunk
                    )

                    if segment.get("text"):
                        # Persist to PostgreSQL (non-blocking — errors are logged)
                        await loop.run_in_executor(
                            None,
                            _persist_transcript,
                            session_id,
                            segment["text"],
                            segment["start_ms"],
                            segment["end_ms"],
                            segment["confidence"],
                        )

                        # Emit transcript_update back to the client
                        await websocket.send_text(
                            json.dumps(
                                {
                                    "event": "transcript_update",
                                    "session_id": session_id,
                                    "text": segment["text"],
                                    "start_ms": segment["start_ms"],
                                    "end_ms": segment["end_ms"],
                                    "confidence": segment["confidence"],
                                }
                            )
                        )

    except WebSocketDisconnect:
        logger.info("ASR WebSocket disconnected (session_id=%s)", session_id)
    except Exception as exc:  # noqa: BLE001
        _pg_logger.error("ASR WebSocket error: %s", exc, exc_info=True)
        try:
            await websocket.close(code=1011)
        except Exception:  # noqa: BLE001
            pass
    finally:
        logger.info("ASR WebSocket closed (session_id=%s)", session_id)


# ── WebSocket: AI Copilot ────────────────────────────────────────────────

@app.websocket("/ws/copilot/{session_id}")
async def ws_copilot(websocket: WebSocket, session_id: str) -> None:
    """WebSocket endpoint for real-time AI Copilot suggestions.

    The agent dashboard connects here to receive:
      - AI-generated troubleshooting suggestions
      - Live transcript segments
      - Escalation alerts
      - Vision / file-analysis results

    Protocol:
        Client → Server : JSON event objects, e.g.
                          ``{"event": "chat_message", "text": "..."}``
        Server → Client : JSON suggestion/event objects, e.g.
                          ``{"event": "suggestion", "type": "...",
                             "content": "...", "confidence": 0.8}``

    The orchestrator (Task 15) will be wired into this endpoint.
    For now the endpoint accepts connections and echoes control messages.
    """
    await websocket.accept()
    logger.info("Copilot WebSocket opened (session_id=%s)", session_id)

    try:
        while True:
            try:
                data = await asyncio.wait_for(websocket.receive(), timeout=30.0)
            except asyncio.TimeoutError:
                await websocket.send_text(json.dumps({"event": "ping"}))
                continue

            if data.get("type") == "websocket.disconnect":
                break

            if "text" in data:
                try:
                    event = json.loads(data["text"])
                except (json.JSONDecodeError, TypeError):
                    continue

                event_type = event.get("event", "")

                if event_type == "ping":
                    await websocket.send_text(json.dumps({"event": "pong"}))
                    continue

                # ── Orchestrated event types (Req 9.1, Req 10.1) ────────
                if event_type in (
                    "transcript_update",
                    "chat_message",
                    "file_uploaded",
                    "frame_captured",
                    "network_degraded",
                    "session_ended",
                    "low_confidence",
                ):
                    # Fire-and-forget dispatch so we can keep reading from the
                    # WebSocket while agents are running.  The orchestrator
                    # streams the final result back via the same websocket.
                    asyncio.create_task(
                        orchestrator.process_event(
                            event_type,
                            event,
                            session_id,
                            websocket,
                        )
                    )

    except WebSocketDisconnect:
        logger.info("Copilot WebSocket disconnected (session_id=%s)", session_id)
    except Exception as exc:  # noqa: BLE001
        _pg_logger.error("Copilot WebSocket error: %s", exc, exc_info=True)
        try:
            await websocket.close(code=1011)
        except Exception:  # noqa: BLE001
            pass
    finally:
        logger.info("Copilot WebSocket closed (session_id=%s)", session_id)


# ── Routers registered as tasks progress ─────────────────────────────────
# from routers import admin
# app.include_router(admin.router, prefix="/api")
