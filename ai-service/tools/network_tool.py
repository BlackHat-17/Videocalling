"""
NetworkTool — MCP tool for WebRTC quality analysis.

Supported actions:
  get_stats       Read raw network quality events from the DB
  analyze_quality Compute a composite quality score (0-100) from stats
  suggest_profile Map a quality score to a video quality profile string
"""
from __future__ import annotations

import logging

import psycopg2

from config import settings
from tools.base_tool import BaseTool

logger = logging.getLogger(__name__)


class NetworkTool(BaseTool):
    # ── BaseTool properties ──────────────────────────────────────────────

    @property
    def name(self) -> str:
        return "network_tool"

    @property
    def description(self) -> str:
        return (
            "Retrieve and analyse WebRTC network quality data for a session "
            "participant. Can fetch raw stats, compute a quality score, or "
            "recommend a video quality profile."
        )

    @property
    def input_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["get_stats", "analyze_quality", "suggest_profile"],
                    "description": "Operation to perform",
                },
                "session_id": {
                    "type": "string",
                    "description": "UUID of the session (required for get_stats)",
                },
                "participant_id": {
                    "type": "string",
                    "description": "UUID of the participant (required for get_stats)",
                },
                "stats": {
                    "type": "object",
                    "description": (
                        "WebRTC stats object (required for analyze_quality). "
                        "Expected keys: packet_loss (%), rtt (ms), jitter (ms), "
                        "available_bitrate (kbps)."
                    ),
                    "properties": {
                        "packet_loss": {"type": "number"},
                        "rtt": {"type": "number"},
                        "jitter": {"type": "number"},
                        "available_bitrate": {"type": "number"},
                    },
                },
                "score": {
                    "type": "number",
                    "description": "Quality score 0-100 (required for suggest_profile)",
                },
            },
            "required": ["action"],
        }

    @property
    def output_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "stats": {"type": "array", "items": {"type": "object"}},
                "score": {"type": "number"},
                "profile": {"type": "string"},
            },
        }

    # ── Execution ────────────────────────────────────────────────────────

    async def execute(self, params: dict) -> dict:
        action: str = params["action"]

        if action == "get_stats":
            return self._get_webrtc_stats(
                params["session_id"], params["participant_id"]
            )
        if action == "analyze_quality":
            score = self._analyze_quality(params["stats"])
            return {"score": score}
        if action == "suggest_profile":
            profile = self._suggest_quality_profile(params["score"])
            return {"profile": profile}

        raise ValueError(f"Unknown action: {action}")

    # ── Private helpers ──────────────────────────────────────────────────

    def _get_webrtc_stats(self, session_id: str, participant_id: str) -> dict:
        """Fetch the most recent network quality events for a participant."""
        sql = """
            SELECT
                id, session_id, participant_id,
                packet_loss, rtt, jitter, available_bitrate,
                quality_score, quality_profile, recorded_at
            FROM network_quality_events
            WHERE session_id = %s
              AND participant_id = %s
            ORDER BY recorded_at DESC
            LIMIT 20
        """
        rows: list[dict] = []
        try:
            conn = psycopg2.connect(settings.DATABASE_URL)
            with conn:
                with conn.cursor() as cur:
                    cur.execute(sql, (session_id, participant_id))
                    columns = [desc[0] for desc in cur.description]
                    for row in cur.fetchall():
                        rows.append(dict(zip(columns, row)))
            conn.close()
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to fetch network stats: %s", exc)
        return {"stats": rows}

    def _analyze_quality(self, stats: dict) -> float:
        """Compute a composite quality score (0–100).

        Formula (mirrors Requirement 15.2):
          score = 100
                  - packet_loss  * 0.30
                  - (rtt / 10)   * 0.25
                  - (jitter / 5) * 0.25
          (available_bitrate contributes 20% weight but is handled by the
           network agent's decision table; this helper focuses on the three
           primary degradation signals.)
        """
        packet_loss: float = float(stats.get("packet_loss", 0))
        rtt: float = float(stats.get("rtt", 0))
        jitter: float = float(stats.get("jitter", 0))

        score = 100.0 - (packet_loss * 0.3) - (rtt / 10 * 0.25) - (jitter / 5 * 0.25)
        # Clamp to [0, 100]
        return max(0.0, min(100.0, score))

    def _suggest_quality_profile(self, score: float) -> str:
        """Map a quality score to a video profile string."""
        if score >= 70:
            return "720p"
        if score >= 50:
            return "480p"
        if score >= 30:
            return "360p"
        return "180p"
