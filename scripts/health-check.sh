#!/bin/bash
echo "=== Health Check ==="
echo ""

PASS=0
FAIL=0

check() {
  local url="$1"
  local label="${2:-$url}"
  if curl -s --max-time 5 "$url" > /dev/null 2>&1; then
    echo "  ✅  $label"
    PASS=$((PASS + 1))
  else
    echo "  ❌  $label  (not responding)"
    FAIL=$((FAIL + 1))
  fi
}

# Application services
check "http://localhost:4000/health"   "API            http://localhost:4000"
check "http://localhost:4001/health"   "Signaling      http://localhost:4001"
check "http://localhost:4004/health"   "AI Service     http://localhost:4004"

# Infrastructure
check "http://localhost:9000/minio/health/live" "MinIO          http://localhost:9000"
check "http://localhost:9090/-/ready"  "Prometheus     http://localhost:9090"
check "http://localhost:3001/api/health" "Grafana       http://localhost:3001"
check "http://localhost:11434"         "Ollama         http://localhost:11434"

# Frontend
check "http://localhost:5173"          "Frontend       http://localhost:5173"

echo ""
echo "  Result: $PASS passed, $FAIL failed"
echo ""

if [ "$FAIL" -gt 0 ]; then
  echo "  Some services are not responding. Run 'docker compose ps' to check status."
  echo "  Check logs with: docker compose logs <service-name>"
  exit 1
else
  echo "  All services healthy!"
fi
