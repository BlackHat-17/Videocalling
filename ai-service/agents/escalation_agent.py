"""
Escalation Agent — detects low-confidence situations and generates handoff summaries.
Implements Requirement 17.
"""
from __future__ import annotations

import json
import logging

import psycopg2
import redis as redis_lib

from config import settings
from llm.llama_client import llama_client

logger = logging.getLogger(__name__)

_redis_client = None


def _get_redis() -> redis_lib.Redis:
    global _redis_client
    if _redis_client is None:
        _redis_client = redis_lib.from_url(settings.REDIS_URL, decode_responses=True)
    return _redis_client


class EscalationAgent:
    """Generates escalation handoff summaries and updates ticket status."""

    async def escalate(
        self,
        session_id: str,
        trigger_reason: str,
        confidence_score: float,
        attempted_actions: list[str] | None = None,
    ) -> dict:
        """Generate handoff summary and update ticket to escalated status.

        Steps:
        1. Check Redis escalation lock — return immediately if already locked.
        2. Set Redis lock (ex=3600) to prevent duplicate escalations.
        3. Use LLaMA 3.2 3B to generate a structured handoff summary JSON.
        4. Fall back gracefully if JSON parse fails.
        5. UPDATE tickets table: set status='escalated' and escalation_summary.
        6. Return structured escalation dict.

        Returns:
            Dict with keys: agent, content, confidence, type, session_id,
            recommended_next_steps, escalation_reason, escalation_locked.
        """
        r = _get_redis()
        lock_key = f"escalation_lock:{session_id}"

        # ── Check / set escalation lock ───────────────────────────────────
        try:
            if r.get(lock_key):
                logger.info(
                    "Escalation already triggered for session %s, skipping.", session_id
                )
                return {
                    "agent": "escalation_agent",
                    "content": "Escalation already in progress.",
                    "confidence": confidence_score,
                    "type": "escalation",
                    "session_id": session_id,
                    "recommended_next_steps": [],
                    "escalation_reason": trigger_reason,
                    "escalation_locked": True,
                }
            r.set(lock_key, "1", ex=3600)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Redis escalation lock check failed: %s", exc)

        # ── Build LLaMA prompt ────────────────────────────────────────────
        actions_text = (
            "\n".join(f"- {a}" for a in (attempted_actions or [])) or "None recorded."
        )

        messages = [
            {
                "role": "system",
                "content": (
                    "You are an escalation specialist. "
                    "Generate a brief handoff summary for a support escalation. "
                    "Return ONLY valid JSON with exactly these keys: "
                    "summary (string), recommended_next_steps (array of strings), "
                    "escalation_reason (string)."
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Session: {session_id}\n"
                    f"Trigger: {trigger_reason}\n"
                    f"Confidence: {confidence_score:.2f}\n"
                    f"Attempted actions:\n{actions_text}\n\n"
                    "Generate escalation handoff JSON."
                ),
            },
        ]

        # ── Call LLaMA — fall back gracefully on any failure ─────────────
        try:
            response = await llama_client.chat(messages)
            text = response.get("message", {}).get("content", "")
            s = text.find("{")
            e = text.rfind("}") + 1
            if s >= 0 and e > s:
                escalation_data = json.loads(text[s:e])
            else:
                raise ValueError("No JSON object found in LLaMA response")
        except Exception as exc:  # noqa: BLE001
            logger.error("LLaMA escalation generation failed: %s", exc)
            escalation_data = {
                "summary": (
                    f"Session requires escalation. "
                    f"Confidence: {confidence_score:.2f}. "
                    f"Reason: {trigger_reason}"
                ),
                "recommended_next_steps": [
                    "Review session transcript",
                    "Contact senior support",
                ],
                "escalation_reason": trigger_reason,
            }

        # ── Update tickets table ─────────────────────────────────────────
        try:
            conn = psycopg2.connect(settings.DATABASE_URL)
            with conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE tickets
                           SET status = 'escalated',
                               escalation_summary = %s,
                               updated_at = NOW()
                         WHERE session_id = %s
                           AND status != 'escalated'
                        """,
                        (escalation_data.get("summary", ""), session_id),
                    )
            conn.close()
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to update ticket escalation status: %s", exc)

        return {
            "agent": "escalation_agent",
            "content": escalation_data.get("summary", ""),
            "confidence": confidence_score,
            "type": "escalation",
            "session_id": session_id,
            "recommended_next_steps": escalation_data.get("recommended_next_steps", []),
            "escalation_reason": escalation_data.get(
                "escalation_reason", trigger_reason
            ),
            "escalation_locked": False,
        }

    async def run(self, payload: dict, session_id: str) -> dict:
        """OrchestratorService entry point.

        Extracts trigger_reason, confidence_score, and attempted_actions
        from *payload* and delegates to :meth:`escalate`.
        """
        trigger_reason: str = payload.get("trigger_reason", "low_confidence")
        confidence_score: float = float(
            payload.get("confidence_score", payload.get("confidence", 0.0))
        )
        attempted_actions: list[str] = payload.get("attempted_actions", [])
        return await self.escalate(
            session_id, trigger_reason, confidence_score, attempted_actions
        )


# ── Module-level singleton ────────────────────────────────────────────────
escalation_agent = EscalationAgent()
