# Real-Time Video Support Platform

A browser-based customer support platform with a self-hosted WebRTC SFU (mediasoup), multi-agent AI Copilot (LLaMA 3.2 3B via Ollama), call recording, file sharing, and full observability. Built for the AtomQuest Hackathon.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                    Browser Clients                              │
│           React + TypeScript + mediasoup-client                 │
│         Agent Dashboard  │  Customer Join Page                  │
└──────────────┬──────────────────────┬───────────────────────────┘
               │ HTTPS / WSS          │ HTTPS / WSS
   ┌───────────▼──────────┐  ┌────────▼───────────────┐
   │   API Server         │  │   Signaling Server      │
   │   Express :4000      │  │   Socket.IO :4001       │
   │   REST + Auth + RBAC │  │   WebRTC SFU (mediasoup)│
   └──────────┬───────────┘  └────────┬────────────────┘
              │                        │
   ┌──────────▼────────────────────────▼────────────────┐
   │              Shared Data Layer                      │
   │  PostgreSQL/pgvector :5432  │  Redis :6379          │
   │  MinIO :9000                │  Ollama :11434         │
   └──────────────────────┬──────────────────────────────┘
                          │
              ┌───────────▼────────────────┐
              │     AI Copilot Service     │
              │     FastAPI :4004          │
              │  Orchestrator + 8 Agents   │
              └───────────┬────────────────┘
                          │
              ┌───────────▼────────────────┐
              │     Observability          │
              │  Prometheus :9090          │
              │  Grafana    :3001          │
              └────────────────────────────┘
```

### AI Agent Pipeline

```
Event (transcript / frame / file / network / session_end)
   │
   ▼
Orchestrator (LLaMA 3.2 3B — event classification + agent selection)
   │
   ├──► Support Agent  ──► Knowledge Tool + CRM Tool
   ├──► Vision Agent   ──► YOLOv8 + OpenCV + LLaMA Vision
   ├──► File Agent     ──► PyMuPDF / python-docx / log parser
   ├──► Network Agent  ──► Quality score + layer selection
   ├──► Summary Agent  ──► Full transcript + chat synthesis
   ├──► Ticketing Agent──► Auto-create/update support tickets
   └──► Escalation Agent── Handoff summary when confidence < 0.5
           │
           ▼
       Judge Agent (synthesize final response, confidence score)
           │
           ▼
   WebSocket → Agent Dashboard (CopilotSidebar)
```

---

## Prerequisites

| Requirement | Minimum | Recommended |
|-------------|---------|-------------|
| Docker Desktop | 4.x+ with Compose V2 | Latest |
| RAM | 8 GB | 16 GB (LLM inference) |
| Disk space | 20 GB free | 30 GB |
| OS | Linux / macOS / Windows (WSL2) | Linux / macOS |
| CPU cores | 2 | 4+ |

> **Windows users:** Enable WSL2 backend in Docker Desktop. The coturn service uses `network_mode: host` which requires WSL2.

---

## Quick Start

### 1. Clone and configure

```bash
git clone <repo-url>
cd video-call-support
cp .env.example .env
```

Open `.env` and set strong values for:
- `POSTGRES_PASSWORD`
- `MINIO_PASSWORD`
- `JWT_SECRET` (min 32 characters)
- `JWT_REFRESH_SECRET` (min 32 characters)
- `TURN_PASSWORD`
Steps to Start
① One-time installs (if not already done)
Tool	Download
Docker Desktop	https://www.docker.com/products/docker-desktop/
Node.js v20 LTS	https://nodejs.org/en/download/
Ollama	https://ollama.com/download
After Ollama installs, pull the model once:

powershell


ollama pull llama3.2
② One-time project setup (run once ever)
powershell


# Backend
cd F:\Aditya\video-call-support\backend
npm install
# Frontend
cd F:\Aditya\video-call-support\frontend
npm install
AI-service deps are handled automatically by the start script (uses your EDU env).

③ Every time you want to run — just this one command
powershell


cd F:\Aditya\video-call-support
.\scripts\dev-start.ps1
This opens 4 terminal windows automatically and starts everything. Docker containers boot first, then all local services.

④ Open in browser
What	URL
App (Frontend)	http://localhost:5173
API	http://localhost:4000
Signaling	http://localhost:4001
AI Service	http://localhost:4004
MinIO Storage UI	http://localhost:9001
⑤ To stop
powershell


cd F:\Aditya\video-call-support
.\scripts\dev-stop.ps1
Then close the 4 terminal windows (or Ctrl+C in each).

## Environment Variables

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `POSTGRES_DB` | `videosupport` | No | PostgreSQL database name |
| `POSTGRES_USER` | `vsuser` | No | PostgreSQL user |
| `POSTGRES_PASSWORD` | _(see .env)_ | **Yes** | PostgreSQL password |
| `MINIO_USER` | `minioadmin` | No | MinIO root user |
| `MINIO_PASSWORD` | _(see .env)_ | **Yes** | MinIO root password |
| `JWT_SECRET` | _(see .env)_ | **Yes** | JWT access token secret (min 32 chars) |
| `JWT_REFRESH_SECRET` | _(see .env)_ | **Yes** | JWT refresh token secret (min 32 chars) |
| `GRAFANA_PASSWORD` | `admin` | No | Grafana admin password |
| `OLLAMA_URL` | `http://localhost:11434` | No | Ollama base URL |
| `MEDIASOUP_ANNOUNCED_IP` | `127.0.0.1` | No | Set to public IP for remote access |
| `TURN_USERNAME` | `turnuser` | No | coturn TURN credential username |
| `TURN_PASSWORD` | _(see .env)_ | **Yes** | coturn TURN credential password |

---

## Known Limitations

- **Ollama RAM**: LLaMA 3.2 3B requires ~6 GB RAM for inference. Ensure Docker Desktop has at least 8 GB memory allocated in its resource settings.
- **coturn `network_mode: host`**: The TURN server uses host networking which may require firewall rules for UDP ports 49152–65535 and TCP/UDP 3478. On Windows, this requires WSL2.
- **mediasoup build dependencies**: The signaling Dockerfile installs `python3`, `make`, and `g++` for building mediasoup native bindings — this is expected and intentional.
- **Whisper ASR**: The `base` model is used by default for speed. Switch to `small` or `medium` in `ai-service/config.py` for better accuracy at the cost of latency.
- **YOLOv8 first run**: On first startup, YOLOv8 downloads model weights (~6 MB) from Ultralytics servers.
- **WebRTC NAT traversal**: For remote access (participants on different networks), set `MEDIASOUP_ANNOUNCED_IP` to your server's public IP address in `.env`.

---

## Implementation Status

| Task | Description | Status |
|------|-------------|--------|
| 1 | Project Scaffolding & Docker Compose | ✅ Complete |
| 2 | PostgreSQL Schema & Migrations | ✅ Complete |
| 3 | JWT Authentication & RBAC Backend | ✅ Complete |
| 4 | Session Management API | ✅ Complete |
| 5 | mediasoup SFU Service | ✅ Complete |
| 6 | Socket.IO Signaling Server | ✅ Complete |
| 7 | React Frontend — Core Video Call UI | ✅ Complete |
| 8 | In-Call Chat with Persistence | ✅ Complete |
| 9 | File Sharing | ✅ Complete |
| 10 | Call Recording | ✅ Complete |
| 11 | Reconnect Handling & Adaptive Quality UI | ✅ Complete |
| 12 | Ollama + LLaMA 3.2 3B Setup & Whisper ASR | ✅ Complete |
| 13 | MCP Tool Registry | ✅ Complete |
| 14 | RAG Knowledge Base | ✅ Complete |
| 15 | Agent Orchestrator & Real-Time Support Agent | ✅ Complete |
| 16 | Vision Agent (YOLOv8) | ✅ Complete |
| 17 | File Analysis Agent | ✅ Complete |
| 18 | Network Quality Agent | ✅ Complete |
| 19 | Ticketing Agent | ✅ Complete |
| 20 | Session Summary Agent | ✅ Complete |
| 21 | Escalation Agent | ✅ Complete |
| 22 | Admin Dashboard | ✅ Complete |
| 23 | Prometheus Metrics & Grafana Dashboards | ✅ Complete |
| 24 | Final Integration, Testing & Demo Preparation | ✅ Complete |

---

## Project Structure

```
video-call-support/
├── backend/                    # Node.js/TypeScript API + Signaling + SFU
│   ├── src/
│   │   ├── api/               # REST endpoints, controllers, routes, middleware
│   │   ├── signaling/         # Socket.IO handlers (session, SFU, chat, reconnect)
│   │   ├── sfu/               # mediasoup Worker pool, transports, recording pipeline
│   │   ├── db/                # PostgreSQL + Redis clients, repositories
│   │   └── metrics/           # Prometheus metrics registration
│   └── Dockerfile
├── ai-service/                 # Python FastAPI AI Copilot
│   ├── agents/                # 8 specialized agents
│   ├── orchestrator/          # Orchestrator + Judge
│   ├── tools/                 # MCP tool implementations
│   ├── rag/                   # Vector store, embeddings, retrieval
│   ├── asr/                   # Whisper ASR client
│   ├── llm/                   # LLaMA/Ollama client
│   └── scripts/               # KB seeding scripts
├── frontend/                   # React + TypeScript + Vite
│   ├── src/
│   │   ├── components/        # VideoGrid, ChatPanel, CopilotSidebar, etc.
│   │   ├── hooks/             # useMediasoup, useSocket, useAICopilot
│   │   ├── pages/             # Login, JoinSession, SessionRoom, Dashboard
│   │   └── store/             # Zustand stores
│   └── Dockerfile
├── db/
│   └── migrations/            # 009 SQL migration files
├── monitoring/
│   ├── prometheus.yml
│   └── grafana/               # Dashboard JSON + provisioning
├── scripts/                   # Utility scripts
│   ├── seed.ts                # Demo user seeding
│   ├── demo-setup.sh          # Full demo environment setup
│   └── health-check.sh        # Service health verification
├── docs/
│   ├── demo-script.md         # Step-by-step demo guide
│   └── architecture.md        # Architecture reference
├── docker-compose.yml
├── docker-compose.dev.yml
└── .env.example
```

---

## License

MIT
