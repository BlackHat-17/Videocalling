# Architecture Overview

## Services

| Service | Port | Technology | Purpose |
|---------|------|------------|---------|
| Frontend | 5173 | React + Vite + TypeScript | Browser UI (agent dashboard, customer join, admin) |
| API | 4000 | Express / TypeScript | REST API — auth, sessions, files, recordings, admin |
| Signaling | 4001 | Socket.IO / TypeScript | WebRTC signaling + mediasoup SFU management |
| AI Service | 4004 | FastAPI / Python | Multi-agent AI Copilot, ASR, RAG, vision |
| PostgreSQL | 5432 | pgvector/pgvector:pg16 | Primary relational + vector database |
| Redis | 6379 | Redis 7 Alpine | Sessions, pubsub, reconnect grace state, cache |
| MinIO | 9000 / 9001 | MinIO | File storage + call recordings (S3-compatible) |
| Ollama | 11434 | Ollama | LLaMA 3.2 3B + nomic-embed-text inference |
| coturn | 3478 | coturn | TURN/STUN for WebRTC NAT traversal |
| Prometheus | 9090 | Prometheus | Metrics collection from all services |
| Grafana | 3001 | Grafana | Metrics visualization dashboards |

---

## AI Agents

The AI Copilot service runs 8 specialized agents orchestrated by a central Orchestrator and a Judge Agent.

### 1. Support Agent
- **Trigger:** `transcript_update` event (every ~5 seconds of speech)
- **Inputs:** Last 60 seconds of transcript, chat history, session metadata
- **Tools:** Knowledge Search Tool, CRM Tool
- **Output:** Troubleshooting steps, potential resolutions, escalation decision, confidence score
- **Model:** LLaMA 3.2 3B

### 2. Vision Agent
- **Trigger:** `frame_captured` event (every 30s) or manual agent trigger
- **Inputs:** Base64-encoded video frame from customer's stream
- **Tools:** Vision Tool (YOLOv8n + OpenCV preprocessing)
- **Output:** Detected objects list, faults, bounding boxes, natural language interpretation
- **Model:** YOLOv8n + LLaMA 3.2 3B

### 3. Knowledge Agent (RAG)
- **Trigger:** Called by Support Agent or Vision Agent when a knowledge query is needed
- **Inputs:** Query string derived from transcript or fault detection
- **Tools:** Knowledge Search Tool (pgvector semantic search)
- **Output:** Top-5 document chunks, source references, synthesized answer, confidence score
- **Model:** all-MiniLM-L6-v2 (embeddings) + LLaMA 3.2 3B (synthesis)

### 4. File Analysis Agent
- **Trigger:** `file_uploaded` event
- **Inputs:** File bytes fetched from MinIO (PDF, DOCX, TXT, CSV, log, image)
- **Tools:** File Tool (PyMuPDF, python-docx, log regex parser, Vision Tool for images)
- **Output:** Extracted text, issue identification, root cause hypothesis, recommended actions
- **Model:** LLaMA 3.2 3B

### 5. Summary Agent
- **Trigger:** `session_ended` event (auto, no-wait from signaling server)
- **Inputs:** Full transcript, chat history, file analysis results, vision captures, session metadata
- **Tools:** Session Tool (fetch all session data)
- **Output:** Structured summary — issue, actions, resolution status, sentiment, follow-up recommendation
- **Model:** LLaMA 3.2 3B

### 6. Network Quality Agent
- **Trigger:** `stats:report` Socket.IO event (every 5 seconds per participant)
- **Inputs:** WebRTC stats — packet loss, RTT, jitter, bitrate, frame drop rate
- **Tools:** Network Tool (compute Quality Score 0–100)
- **Output:** Recommended quality profile (720p / 480p / 360p / 180p), reason string
- **Model:** Rule-based decision table + LLaMA 3.2 3B for edge cases

### 7. Ticketing Agent
- **Trigger:** Orchestrator decides issue requires tracking (confidence > 0.7, hardware fault or escalation)
- **Inputs:** Session ID, issue summary, transcript excerpt, file IDs
- **Tools:** Ticket Tool (INSERT/UPDATE tickets table), CRM Tool
- **Output:** Ticket ID, linked to session and customer record
- **Model:** LLaMA 3.2 3B for ticket description generation

### 8. Escalation Agent
- **Trigger:** Judge Agent confidence score < 0.5 OR Knowledge Agent similarity < 0.6
- **Inputs:** Session ID, trigger reason, confidence score, actions already attempted
- **Tools:** Ticket Tool (update status to `escalated`)
- **Output:** Handoff summary card, suggested escalation target
- **Model:** LLaMA 3.2 3B

---

## Data Flow

### WebRTC Call Setup

```
Client A                  Signaling Server              Client B
   │                           │                           │
   │──session:join────────────►│                           │
   │◄─sfu:rtp-capabilities─────│                           │
   │──sfu:create-transport─────►│                           │
   │◄─transport-params──────────│                           │
   │──sfu:connect-transport────►│                           │
   │──sfu:produce──────────────►│──sfu:new-producer────────►│
   │                           │◄─sfu:consume──────────────│
   │                           │──consumer-params──────────►│
   │◄════════ RTP media via mediasoup SFU ════════════════►│
```

### AI Copilot Pipeline

```
Signaling Server
   │ Audio chunks (PCM) via WebSocket
   ▼
AI Service /ws/asr
   │ Whisper transcription (5s chunks)
   ▼
PostgreSQL session_transcripts
   │ transcript_update event
   ▼
Orchestrator.process_event()
   │ LLaMA 3.2 3B classifies event
   ├── asyncio.gather() → Support Agent + Knowledge Agent (parallel)
   ├── Sequential → File Agent (on file upload)
   └── Async → Summary Agent (on session end)
          │
          ▼
    Judge Agent → synthesize + confidence score
          │
          ▼
    WebSocket /ws/copilot/{session_id}
          │
          ▼
    CopilotSidebar (agent browser)
```

### Recording Pipeline

```
mediasoup Producers (audio + video)
   │ PlainTransport (RTP)
   ▼
FFmpeg process (per session)
   │ -i rtp://127.0.0.1:audio_port -i rtp://127.0.0.1:video_port
   │ -c:a aac -c:v copy -f mp4
   ▼
MinIO (streaming upload via pipe)
   │
   ▼
PostgreSQL recordings table (status: recording → processing → ready)
   │
   ▼
Presigned URL (7-day expiry) → Agent Dashboard
```

---

## Database Schema (Key Tables)

| Table | Purpose |
|-------|---------|
| `users` | User accounts with bcrypt password hashes |
| `refresh_tokens` | JWT refresh token records (HttpOnly cookie) |
| `sessions` | Support session records with invite tokens |
| `session_participants` | Join/leave events with duration tracking |
| `chat_messages` | Persisted chat with type (text/file/system) |
| `session_files` | File metadata + MinIO object keys |
| `file_analysis` | AI-generated file analysis results |
| `recordings` | Recording lifecycle with MinIO key |
| `tickets` | Auto-created support tickets |
| `session_transcripts` | Whisper ASR output with timestamps |
| `vision_captures` | YOLOv8 frame analysis results |
| `session_summaries` | LLaMA-generated post-call summaries |
| `network_quality_events` | WebRTC stats snapshots + quality changes |
| `tool_executions` | MCP tool audit log with latency |
| `kb_chunks` | pgvector embeddings for RAG knowledge base |

---

## Security Architecture

- **Authentication:** JWT (HS256, 24h access token) + refresh token (7d, HttpOnly cookie)
- **Authorization:** RBAC middleware — agent, customer, admin roles enforced at every route
- **Media encryption:** DTLS + SRTP for all WebRTC streams
- **File access:** MinIO presigned URLs with 1-hour expiry (7 days for recordings)
- **Input validation:** JSON Schema validation on all request bodies
- **XSS prevention:** Chat message sanitization before persistence and broadcast
- **Rate limiting:** 100 req/min per IP (public), 1000 req/min per user (authenticated)
- **Invite tokens:** Cryptographically random 32-byte URL-safe base64, 24-hour expiry

---

## Monitoring Architecture

```
API :4000/metrics ────────┐
Signaling :4001/metrics ──┤
AI Service :4004/metrics ─┤──► Prometheus :9090 ──► Grafana :3001
                          │
                          └── Scrape interval: 15s
```

### Grafana Dashboards

| Dashboard | Key Panels |
|-----------|-----------|
| System Overview | Active sessions, participants, error rate, request latency |
| WebRTC Quality | Packet loss %, RTT distribution, quality change events, layer switches |
| AI Performance | Agent invocation rate, p50/p95/p99 latency, tool execution counts, LLM token rate |
