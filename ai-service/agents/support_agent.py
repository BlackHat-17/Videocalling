"""
Real-Time Support Agent — analyzes live transcript and generates troubleshooting steps.

Implements Requirement 10:
  - Invoked with transcript segment and session metadata.
  - Uses LLaMA 3.2 3B to produce troubleshooting steps, resolutions, and
    escalation decision.
  - Calls Knowledge Search Tool when relevant (Req 10.3).
"""
from __future__ import annotations

import json
import logging
from typing import Any

from llm.llama_client import llama_client
from tools.registry import tool_registry

logger = logging.getLogger(__name__)


class SupportAgent:
    """Real-time support agent that analyses transcript and returns recommendations.

    The agent:
    1. Extracts the transcript text from *payload*.
    2. Calls the ``knowledge_search_tool`` to pull relevant KB context.
    3. Sends a structured prompt to LLaMA 3.2 3B.
    4. Returns a dict with troubleshooting steps, resolution, and confidence.
    """

    async def run(
        self,
        payload: dict[str, Any],
        session_id: str,
    ) -> dict[str, Any]:
        """Execute the support agent against the given *payload*.

        Args:
            payload:    Event payload — expected to contain ``text`` or
                        ``transcript`` key plus optional ``chat_history``.
            session_id: The active session identifier (used for tool auth).

        Returns:
            A dict with keys: ``agent``, ``content``, ``troubleshooting_steps``,
            ``resolution``, ``confidence``, ``escalate``.
        """
        transcript: str = payload.get("text", payload.get("transcript", ""))
        chat_history: list[dict] = payload.get("chat_history", [])

        # ── Knowledge Base lookup ────────────────────────────────────────
        kb_context = ""
        try:
            kb_result = await tool_registry.execute(
                "knowledge_search_tool",
                {"query": transcript[:500] if transcript else "general support"},
                session_id=session_id,
                agent_name="support_agent",
            )
            if kb_result.success and kb_result.output.get("found"):
                chunks: list[str] = kb_result.output.get("chunks", [])
                kb_context = "\n".join(chunks[:3])
        except Exception as exc:  # noqa: BLE001
            logger.warning("SupportAgent: KB search failed — %s", exc)

        # ── Summarise recent chat context ────────────────────────────────
        chat_context = ""
        if chat_history:
            recent = chat_history[-5:]  # last 5 messages for brevity
            chat_context = "\n".join(
                f"{m.get('sender_role', 'user')}: {m.get('content', '')}"
                for m in recent
            )

        # ── LLM prompt ──────────────────────────────────────────────────
        system_prompt = (
            "You are a real-time customer support assistant. "
            "Analyse the customer's transcript and generate actionable support recommendations. "
            "Use the knowledge base context when available. "
            "Respond ONLY with valid JSON — no markdown, no extra text."
        )

        user_content_parts = [f"Transcript:\n{transcript}"]
        if kb_context:
            user_content_parts.append(f"Knowledge base context:\n{kb_context}")
        if chat_context:
            user_content_parts.append(f"Recent chat:\n{chat_context}")
        user_content_parts.append(
            "Respond with JSON containing exactly these fields:\n"
            '  "troubleshooting_steps": array of strings,\n'
            '  "resolution": string,\n'
            '  "confidence": float 0.0–1.0,\n'
            '  "escalate": boolean.'
        )

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": "\n\n".join(user_content_parts)},
        ]

        # ── Call LLM ────────────────────────────────────────────────────
        result: dict[str, Any] = {}
        try:
            response = await llama_client.chat(messages)
            text: str = response.get("message", {}).get("content", "")

            # Strip possible markdown fences
            stripped = text.strip()
            if stripped.startswith("```"):
                lines = stripped.splitlines()
                stripped = "\n".join(
                    line for line in lines if not line.startswith("```")
                ).strip()

            try:
                result = json.loads(stripped)
            except json.JSONDecodeError:
                # Wrap raw text as a single resolution step
                logger.warning("SupportAgent: LLM returned non-JSON; wrapping as resolution")
                result = {
                    "troubleshooting_steps": [stripped] if stripped else [],
                    "resolution": stripped,
                    "confidence": 0.6,
                    "escalate": False,
                }
        except Exception as exc:  # noqa: BLE001
            logger.error("SupportAgent LLM error (session=%s): %s", session_id, exc, exc_info=True)
            result = {
                "troubleshooting_steps": [],
                "resolution": "Unable to generate response.",
                "confidence": 0.0,
                "escalate": False,
            }

        # ── Normalise fields ────────────────────────────────────────────
        result.setdefault("troubleshooting_steps", [])
        result.setdefault("resolution", "")
        result.setdefault("escalate", False)

        try:
            result["confidence"] = float(result.get("confidence", 0.6))
            result["confidence"] = max(0.0, min(1.0, result["confidence"]))
        except (TypeError, ValueError):
            result["confidence"] = 0.6

        # Standardised fields consumed by the Judge Agent
        result["agent"] = "support_agent"
        result["content"] = result.get("resolution") or str(
            result.get("troubleshooting_steps", [])
        )
        return result


# ── Singleton ────────────────────────────────────────────────────────────
support_agent = SupportAgent()
