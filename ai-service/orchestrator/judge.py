"""
Judge Agent — synthesizes outputs from multiple agents into a final response.

Receives the collected outputs from all specialist agents, resolves conflicts,
assigns an overall confidence score, and optionally triggers escalation when
confidence falls below 0.5 (Requirement 17.1).
"""
from __future__ import annotations

import json
import logging
from typing import Any

from llm.llama_client import llama_client

logger = logging.getLogger(__name__)


class JudgeAgent:
    """Synthesizes agent outputs into a single actionable response.

    The judge uses LLaMA 3.2 3B to merge potentially conflicting agent outputs
    into one clear recommendation.  If the synthesized confidence score drops
    below 0.5, the ``escalate`` flag is set to ``True`` so the orchestrator can
    trigger the Escalation Agent (Req 9.5, Req 17.1).
    """

    async def synthesize(
        self,
        agent_outputs: list[dict[str, Any]],
        event_type: str,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        """Merge *agent_outputs* into a final structured response.

        Args:
            agent_outputs: List of dicts returned by each specialist agent.
            event_type:    The original orchestrator event type.
            payload:       The raw event payload for additional context.

        Returns:
            A dict with at minimum: ``content``, ``confidence`` (float 0-1),
            ``action_items`` (list[str]), ``escalate`` (bool), ``type`` (str).
        """
        if not agent_outputs:
            logger.warning("JudgeAgent.synthesize called with no agent outputs")
            return {
                "type": "suggestion",
                "content": "No agent outputs to synthesize.",
                "confidence": 0.0,
                "action_items": [],
                "escalate": False,
            }

        # Build a concise summary of all agent outputs for the prompt
        outputs_text = "\n\n".join(
            f"Agent {i + 1} ({o.get('agent', 'unknown')}):\n"
            f"  Content: {o.get('content', '')}\n"
            f"  Confidence: {o.get('confidence', 0):.2f}"
            for i, o in enumerate(agent_outputs)
        )

        messages = [
            {
                "role": "system",
                "content": (
                    "You are a judge agent for a customer support AI system. "
                    "Your task is to synthesize the following agent outputs into "
                    "a single, clear, actionable response for the support agent. "
                    "Assign an overall confidence score (0.0–1.0) reflecting how "
                    "confident you are in the synthesized answer. "
                    "Respond ONLY with valid JSON — no markdown, no extra text."
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Event type: {event_type}\n\n"
                    f"Agent outputs:\n{outputs_text}\n\n"
                    "Respond with JSON object containing exactly these fields:\n"
                    '  "content": string — the synthesized recommendation,\n'
                    '  "confidence": float 0.0–1.0,\n'
                    '  "action_items": array of strings,\n'
                    '  "escalate": boolean.'
                ),
            },
        ]

        result: dict[str, Any] = {}
        try:
            response = await llama_client.chat(messages)
            text: str = response.get("message", {}).get("content", "")

            # Strip possible markdown code fences
            stripped = text.strip()
            if stripped.startswith("```"):
                lines = stripped.splitlines()
                stripped = "\n".join(
                    line for line in lines if not line.startswith("```")
                ).strip()

            try:
                result = json.loads(stripped)
            except json.JSONDecodeError:
                # Fallback: wrap raw text as content
                logger.warning("JudgeAgent: LLM returned non-JSON; wrapping as content")
                result = {
                    "content": stripped or str(agent_outputs[0].get("content", "")),
                    "confidence": 0.7,
                    "action_items": [],
                    "escalate": False,
                }
        except Exception as exc:  # noqa: BLE001
            logger.error("JudgeAgent synthesis error: %s", exc, exc_info=True)
            # Graceful fallback: use first agent's content
            best_output = max(
                agent_outputs, key=lambda o: o.get("confidence", 0.0)
            )
            result = {
                "content": best_output.get("content", "Unable to synthesize response."),
                "confidence": best_output.get("confidence", 0.5),
                "action_items": best_output.get("troubleshooting_steps", []),
                "escalate": False,
            }

        # Normalise required fields
        result.setdefault("content", "")
        result.setdefault("action_items", [])
        result.setdefault("escalate", False)

        # Coerce confidence to float in [0, 1]
        try:
            result["confidence"] = float(result.get("confidence", 0.5))
            result["confidence"] = max(0.0, min(1.0, result["confidence"]))
        except (TypeError, ValueError):
            result["confidence"] = 0.5

        # Set escalate=True if confidence is below threshold (Req 17.1)
        if result["confidence"] < 0.5:
            result["escalate"] = True

        result["type"] = "suggestion"
        return result
