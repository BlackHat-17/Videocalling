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

### 2. Start all services

```bash
docker compose up -d
```

Wait for all health checks to pass (~60 seconds on first run):

```bash
docker compose ps
```

### 3. Pull Ollama models (first run — takes a few minutes)

```bash
docker exec vs_ollama ollama pull llama3.2:3b
docker exec vs_ollama ollama pull nomic-embed-text
```

Or use the automated setup script:

```bash
bash scripts/demo-setup.sh
```

### 4. Seed demo data

```bash
docker compose exec api npx ts-node /app/../scripts/seed.ts
```

### 5. Open the app

Navigate to **http://localhost:5173** and log in with demo credentials below.

---

## Service URLs

| Service | URL | Notes |
|---------|-----|-------|
| Frontend | http://localhost:5173 | React SPA |
| API | http://localhost:4000 | REST API + health |
| Signaling | http://localhost:4001 | Socket.IO + SFU |
| AI Service | http://localhost:4004 | FastAPI AI Copilot |
| MinIO Console | http://localhost:9001 | Object storage UI |
| MinIO API | http://localhost:9000 | S3-compatible API |
| Grafana | http://localhost:3001 | Monitoring dashboards |
| Prometheus | http://localhost:9090 | Metrics scraper |
| PostgreSQL | localhost:5432 | Database (internal) |
| Redis | localhost:6379 | Cache/pubsub (internal) |
| Ollama | http://localhost:11434 | LLM inference (internal) |
| coturn TURN | localhost:3478 | WebRTC NAT traversal |

---

## Demo Credentials

Seed these accounts by running the seed script above.

| Role | Email | Password |
|------|-------|----------|
| Agent | agent@test.com | Agent123! |
| Admin | admin@test.com | Admin123! |
| Customer | customer@test.com | Customer123! |

---

## Seeding Demo Data

```bash
# Seed demo users (agent, admin, customer)
docker compose exec api npx ts-node /app/../scripts/seed.ts

# Pull LLM models
docker exec vs_ollama ollama pull llama3.2:3b
docker exec vs_ollama ollama pull nomic-embed-text

# Seed knowledge base articles
docker compose exec -T ai-service python scripts/seed_kb.py

# Or run everything at once:
bash scripts/demo-setup.sh
```

---

## Development Mode (hot-reload)

```bash
# Start with dev overrides (volume mounts for live reload)
docker compose -f docker-compose.yml -f docker-compose.dev.yml up

# Or run services individually outside Docker:
cd backend && npm run dev          # API on :4000
cd backend && npm run dev:signaling # Signaling on :4001
cd ai-service && uvicorn main:app --reload --port 4004
cd frontend && npm run dev         # Vite dev server on :5173
```

---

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
| `OLLAMA_URL` | `http://ollama:11434` | No | Ollama base URL |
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
