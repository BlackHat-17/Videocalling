# Demo Script: Real-Time Video Support Platform

This guide walks through a complete end-to-end demo of all major features. Estimated duration: **10–15 minutes**.

---

## Pre-Demo Checklist

Run through these steps before the demo starts:

- [ ] `docker compose up -d` — all 11 services running (`docker compose ps` shows all healthy)
- [ ] `bash scripts/demo-setup.sh` — users seeded, models pulled, knowledge base populated
- [ ] `bash scripts/health-check.sh` — all health endpoints respond ✅
- [ ] Open two browser windows side-by-side (or one normal + one incognito)
- [ ] Have a sample file ready to upload (e.g., a `.txt` log or `.pdf` document)
- [ ] Grafana open at http://localhost:3001 in a third tab (optional, for live metrics)

---

## Demo Flow

### Step 1: Agent Login

1. In **Window A**, navigate to **http://localhost:5173**
2. Log in with `agent@test.com` / `Agent123!`
3. You land on the **Agent Dashboard** showing your session history

**Talking point:** Role-based access — agents see the full dashboard; customers only see the join page.

---

### Step 2: Create a Session

1. Click **"+ Create Session"** (or "New Session")
2. Enter a title: `Customer Support Demo`
3. Click **Create**
4. The system generates a session with a unique invite URL
5. Copy the invite URL from the session details panel

**Talking point:** Invite tokens are cryptographically random (32 bytes), URL-safe base64, and expire after 24 hours.

---

### Step 3: Customer Joins

1. In **Window B** (incognito), paste the invite URL
2. On the join page, enter display name: `Demo Customer`
3. Click **"Join Session"**

**Expected result:** Both windows should now be in the session room. You'll see video tiles for both participants.

**Talking point:** No pre-registration required for customers — they join via the invite link alone.

---

### Step 4: Live Video Call

1. Both participants should see each other's video
2. Demonstrate **mute/unmute** — click the microphone button; the tile shows a mute indicator
3. Demonstrate **video on/off** — click the camera button
4. Point out the **quality badge** in the top-right corner of each video tile (green = 720p)

**Talking point:** All media flows through our self-hosted mediasoup SFU — no third-party video API. DTLS + SRTP encryption end-to-end.

---

### Step 5: In-Call Chat

1. Open the **Chat panel** (Chat button in the top header)
2. As the agent, type: `Hello! How can I help you today?` and send
3. Switch to the customer window and reply: `My router keeps disconnecting every few hours`
4. Back in the agent window, show the **timestamped message history**

**Talking point:** Messages are persisted to PostgreSQL within 200ms. Chat history survives reconnects and is always available in the session record.

---

### Step 6: File Upload

1. In the customer window, click the **paperclip / attach** button in chat
2. Select a sample log file (`.txt`, `.pdf`, or `.log`)
3. The file uploads and appears as a **file card** in the chat

4. Switch to the agent window — within 5–10 seconds, a **File Analysis card** appears in the AI Copilot sidebar showing extracted content and LLaMA-generated insights

**Talking point:** Files go to MinIO (self-hosted S3). The File Analysis Agent uses PyMuPDF/python-docx/log-parser + LLaMA 3.2 3B to auto-summarize within 30 seconds.

---

### Step 7: AI Copilot (Agent-Only)

1. In the agent window, open the **AI Copilot sidebar** (if not already visible)
2. Speak about the issue: _"My router keeps disconnecting, I've already rebooted it twice"_
3. The transcript feed shows live speech-to-text (Whisper ASR)
4. Within ~5 seconds, the **Support Agent** generates suggestion cards:
   - Troubleshooting steps
   - Knowledge base matches (from the pre-seeded router guide)
   - Confidence score

**Talking point:** The Orchestrator uses LLaMA 3.2 3B to classify the event, selects the Support Agent + Knowledge Agent in parallel, passes results to the Judge Agent which synthesizes a final response. Target latency: < 5 seconds.

---

### Step 8: Call Recording

1. In the agent window, click the **Record** button (agent-only control)
2. A **red pulsing dot + timer** appears indicating active recording
3. Wait 20–30 seconds, then click **Stop Recording**
4. The system processes and uploads the recording to MinIO
5. A **"Download Recording"** link appears — click to download the MP4

**Talking point:** mediasoup PlainTransport pipes audio + video streams to FFmpeg, which muxes them into a single MP4. Stored in MinIO with a 7-day presigned download URL.

---

### Step 9: End Session

1. In the agent window, click **End Session** (the red phone / end button)
2. A `session:ended` event is broadcast to all participants
3. The customer window shows a "Session ended" notification

4. In the Agent Dashboard, find the completed session — the **Session Summary** is now available:
   - Issue description
   - Actions taken
   - Resolution status
   - Customer sentiment (positive / neutral / negative / frustrated)

**Talking point:** The Summary Agent kicks off automatically on session end. It reads the full transcript, chat, files, and vision results, then generates a structured summary using LLaMA 3.2 3B — typically ready within 60 seconds.

---

### Step 10: Admin Dashboard

1. Open a new tab and log in as `admin@test.com` / `Admin123!`
2. Navigate to the **Admin Dashboard**
3. Show:
   - **Live Sessions** table (your just-ended session is there with full details)
   - **Metrics Cards** — active sessions, participants, error rate
   - **AI Copilot Feed** — last 50 AI recommendations across all sessions
   - **Ticket Metrics** — auto-created ticket from the session
   - **Recordings List** — the MP4 recording with download link
   - **Agent Performance** — sessions handled, avg duration

4. Switch to **Grafana** (http://localhost:3001):
   - Open the **System Overview** dashboard
   - Open the **WebRTC Quality** dashboard (packet loss, RTT, quality changes)
   - Open the **AI Performance** dashboard (agent invocation counts, latency distributions)

---

## Performance Checkpoints

| Metric | Target | Notes |
|--------|--------|-------|
| Video/audio established | < 3 seconds | After both participants connect |
| Chat message delivery | < 200 ms | Under normal network conditions |
| AI suggestion latency | < 5 seconds | Transcript → Copilot card |
| File analysis latency | < 30 seconds | Upload → analysis card |
| Session summary | < 60 seconds | After session ends |
| Recording download ready | < 30 seconds | After stop recording |

---

## Troubleshooting During Demo

| Issue | Fix |
|-------|-----|
| Video tiles blank | Check browser permissions for camera/microphone |
| AI suggestions not appearing | Verify Ollama is running: `docker logs vs_ollama` |
| File upload fails | Check MinIO health: `curl http://localhost:9000/minio/health/live` |
| Session summary missing | Wait 60s; check AI service: `docker logs vs_ai_service` |
| Services not starting | Run `bash scripts/health-check.sh` and check failing services |
