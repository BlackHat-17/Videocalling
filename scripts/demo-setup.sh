#!/bin/bash
set -e

echo "=== Video Support Platform - Demo Setup ==="
echo ""

# ── 1. Wait for API to be ready ──────────────────────────────────────
echo "Waiting for API to be ready..."
RETRIES=30
COUNT=0
until curl -s http://localhost:4000/health > /dev/null 2>&1; do
  COUNT=$((COUNT + 1))
  if [ "$COUNT" -ge "$RETRIES" ]; then
    echo "ERROR: API did not become ready after ${RETRIES} attempts. Is docker compose up running?"
    exit 1
  fi
  echo "  ...still waiting (attempt $COUNT/$RETRIES)"
  sleep 2
done
echo "API is ready."
echo ""

# ── 2. Seed demo users ───────────────────────────────────────────────
echo "Seeding demo users..."
docker compose exec -T api npx ts-node scripts/seed.ts
echo "Demo users seeded."
echo ""

# ── 3. Pull Ollama models ────────────────────────────────────────────
echo "Pulling LLM models (this may take several minutes depending on your connection)..."
echo "  → llama3.2:3b (~2 GB)"
docker exec vs_ollama ollama pull llama3.2:3b
echo "  → nomic-embed-text (~300 MB)"
docker exec vs_ollama ollama pull nomic-embed-text
echo "Models pulled."
echo ""

# ── 4. Seed knowledge base ───────────────────────────────────────────
echo "Seeding knowledge base..."
docker compose exec -T ai-service python scripts/seed_kb.py
echo "Knowledge base seeded."
echo ""

# ── 5. Verify services ───────────────────────────────────────────────
echo "Running health checks..."
bash "$(dirname "$0")/health-check.sh"
echo ""

echo "==========================================="
echo "  Demo Ready!"
echo "==========================================="
echo ""
echo "  Frontend:    http://localhost:5173"
echo "  API:         http://localhost:4000"
echo "  Signaling:   http://localhost:4001"
echo "  AI Service:  http://localhost:4004"
echo "  Grafana:     http://localhost:3001  (admin / \$GRAFANA_PASSWORD)"
echo "  MinIO:       http://localhost:9001  (minioadmin / \$MINIO_PASSWORD)"
echo ""
echo "  Demo credentials:"
echo "    Agent:    agent@test.com    / Agent123!"
echo "    Admin:    admin@test.com    / Admin123!"
echo "    Customer: customer@test.com / Customer123!"
echo ""
echo "  See docs/demo-script.md for a step-by-step walkthrough."
echo ""
