"""
Session Summary Agent — generates structured post-session summaries.
Implements Requirement 14.
"""
from __future__ import annotations

import json
import logging

import psycopg2

from config import settings
from llm.llama_client import llama_client

logger = logging.getLogger(__name__)


class SummaryAgent:
    """Generates a structured summary of a completed support session."""

    async def generate(self, session_id: str) -> dict:
        """Fetch session data and produce a structured summary with LLaMA.

        Steps:
        1. Fetch transcript segments, chat messages, vision captures,
           file analysis results, and linked ticket_id from PostgreSQL.
        2. Build a LLaMA prompt from the collected data.
        3. Parse the JSON response (fall back gracefully on failure).
        4. Determine customer sentiment from the transcript text.
        5. Persist the summary to ``session_summaries`` table.
        6. If a ticket is linked, update it with the summary.
        7. Return the summary dict.

        Returns:
            Dict with keys: session_id, summary, key_issues, resolution,
            customer_sentiment, next_steps, ticket_id.
        """
        # ── Gather session data ──────────────────────────────────────────
        transcript_text = ""
        chat_text = ""
        ticket_id: str | None = None
        detected_faults: list[str] = []

        try:
            conn = psycopg2.connect(settings.DATABASE_URL)
            with conn:
                with conn.cursor() as cur:
                    # Transcript
                    cur.execute(
                        "SELECT text FROM session_transcripts "
                        "WHERE session_id = %s ORDER BY start_time_ms",
                        (session_id,),
                    )
                    rows = cur.fetchall()
                    transcript_text = " ".join(r[0] for r in rows if r[0])

                    # Chat messages
                    cur.execute(
                        "SELECT sender_name, content FROM chat_messages "
                        "WHERE session_id = %s ORDER BY sent_at",
                        (session_id,),
                    )
                    chat_rows = cur.fetchall()
                    chat_text = "\n".join(
                        f"{r[0]}: {r[1]}" for r in chat_rows if r[1]
                    )

                    # Vision captures — detected faults
                    cur.execute(
                        "SELECT detected_faults FROM vision_captures "
                        "WHERE session_id = %s",
                        (session_id,),
                    )
                    for (faults_json,) in cur.fetchall():
                        if faults_json:
                            try:
                                faults = (
                                    json.loads(faults_json)
                                    if isinstance(faults_json, str)
                                    else faults_json
                                )
                                detected_faults.extend(faults if isinstance(faults, list) else [])
                            except (json.JSONDecodeError, TypeError):
                                pass

                    # Linked ticket
                    cur.execute(
                        "SELECT id FROM tickets WHERE session_id = %s LIMIT 1",
                        (session_id,),
                    )
                    row = cur.fetchone()
                    ticket_id = str(row[0]) if row else None

            conn.close()
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to fetch session data for summary (session=%s): %s", session_id, exc)

        # ── Build LLaMA prompt ────────────────────────────────────────────
        faults_text = ", ".join(detected_faults) if detected_faults else "None detected."
        messages = [
            {
                "role": "system",
                "content": (
                    "You are a support session analyst. "
                    "Generate a structured post-session summary. "
                    "Return ONLY valid JSON with exactly these keys: "
                    "summary (string), key_issues (array of strings), "
                    "resolution (string), customer_sentiment (one of: positive, neutral, negative), "
                    "next_steps (array of strings)."
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Session ID: {session_id}\n\n"
                    f"Transcript:\n{transcript_text[:3000] or 'No transcript available.'}\n\n"
                    f"Chat:\n{chat_text[:1500] or 'No chat messages.'}\n\n"
                    f"Detected hardware faults: {faults_text}\n\n"
                    "Generate session summary JSON."
                ),
            },
        ]

        try:
            response = await llama_client.chat(messages)
            text = response.get("message", {}).get("content", "")
            s = text.find("{")
            e = text.rfind("}") + 1
            if s >= 0 and e > s:
                summary_data = json.loads(text[s:e])
            else:
                raise ValueError("No JSON object found in LLaMA response")
        except Exception as exc:  # noqa: BLE001
            logger.error("LLaMA summary generation failed (session=%s): %s", session_id, exc)
            summary_data = {
                "summary": f"Support session {session_id} completed.",
                "key_issues": [],
                "resolution": "Session ended.",
                "customer_sentiment": "neutral",
                "next_steps": [],
            }

        # ── Persist to session_summaries ─────────────────────────────────
        try:
            conn = psycopg2.connect(settings.DATABASE_URL)
            with conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO session_summaries
                            (session_id, summary, key_issues, resolution,
                             customer_sentiment, next_steps, ticket_id)
                        VALUES (%s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (session_id) DO UPDATE SET
                            summary = EXCLUDED.summary,
                            key_issues = EXCLUDED.key_issues,
                            resolution = EXCLUDED.resolution,
                            customer_sentiment = EXCLUDED.customer_sentiment,
                            next_steps = EXCLUDED.next_steps,
                            ticket_id = EXCLUDED.ticket_id,
                            created_at = NOW()
                        """,
                        (
                            session_id,
                            summary_data.get("summary", ""),
                            json.dumps(summary_data.get("key_issues", [])),
                            summary_data.get("resolution", ""),
                            summary_data.get("customer_sentiment", "neutral"),
                            json.dumps(summary_data.get("next_steps", [])),
                            ticket_id,
                        ),
                    )

                    # Update linked ticket with summary if present
                    if ticket_id:
                        cur.execute(
                            """
                            UPDATE tickets
                               SET description = CONCAT(description, E'\n\n--- AI Summary ---\n', %s),
                                   updated_at = NOW()
                             WHERE id = %s
                            """,
                            (summary_data.get("summary", ""), ticket_id),
                        )

            conn.close()
        except Exception as exc:  # noqa: BLE001
            logger.error(
                "Failed to persist session summary (session=%s): %s", session_id, exc
            )

        return {
            "session_id": session_id,
            "ticket_id": ticket_id,
            **summary_data,
        }

    async def run(self, payload: dict, session_id: str) -> dict:
        """OrchestratorService entry point."""
        return await self.generate(session_id)


# ── Module-level singleton ────────────────────────────────────────────────
summary_agent = SummaryAgent()
