"""
Agent Orchestrator — routes events to specialist agents, collects results,
passes to Judge Agent, streams final response via WebSocket.

Implements Requirement 9 (real-time orchestration) and Requirement 10
(support agent dispatch).
"""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from llm.llama_client import llama_client

logger = logging.getLogger(__name__)

# Maps each event type to the list of agent names that should handle it.
EVENT_AGENT_MAP: dict[str, list[str]] = {
    "transcript_update": ["support_agent"],
    "file_uploaded": ["file_analysis_agent"],
    "frame_captured": ["vision_agent"],
    "network_degraded": ["network_agent"],
    "session_ended": ["summary_agent", "ticketing_agent"],
    "low_confidence": ["escalation_agent"],
    "chat_message": ["support_agent"],
}


class OrchestratorService:
    """Routes events to specialist agents and synthesizes a final response.

    Usage::

        orchestrator.register_agent("support_agent", support_agent)
        result = await orchestrator.process_event(
            "transcript_update", payload, session_id, websocket
        )
    """

    def __init__(self) -> None:
        self._agents: dict[str, Any] = {}

    def register_agent(self, name: str, agent: Any) -> None:
        """Register an agent instance under *name*."""
        self._agents[name] = agent
        logger.info("Agent registered: %s", name)

    async def process_event(
        self,
        event_type: str,
        payload: dict[str, Any],
        session_id: str,
        websocket: Any = None,
    ) -> dict[str, Any]:
        """Classify event, dispatch to agents in parallel, synthesize and stream result.

        Steps:
        1. Look up relevant agent names for *event_type*.
        2. Run all registered agents concurrently via ``asyncio.gather``.
        3. Filter out exceptions (logged but non-fatal — Req 9.8).
        4. Pass outputs to Judge Agent for synthesis.
        5. If confidence < 0.5, trigger escalation_agent.
        6. Stream final response back over *websocket* if provided (Req 9.6).

        Returns:
            The synthesized judge response dict.
        """
        agent_names = EVENT_AGENT_MAP.get(event_type, [])
        if not agent_names:
            logger.debug("No agents mapped for event_type=%s", event_type)
            return {"response": "No agents available for this event.", "confidence": 0.0}

        # Build coroutine list for all registered agents in the map
        tasks: list[Any] = []
        active_agent_names: list[str] = []
        for name in agent_names:
            agent = self._agents.get(name)
            if agent is None:
                logger.debug("Agent '%s' not registered, skipping.", name)
                continue
            tasks.append(agent.run(payload, session_id))
            active_agent_names.append(name)

        if not tasks:
            logger.warning("No registered agents for event_type=%s", event_type)
            return {"response": "No agents available for this event.", "confidence": 0.0}

        # Run agents in parallel; capture exceptions without aborting (Req 9.8)
        raw_results = await asyncio.gather(*tasks, return_exceptions=True)

        agent_outputs: list[dict[str, Any]] = []
        for idx, result in enumerate(raw_results):
            if isinstance(result, Exception):
                agent_name = (
                    active_agent_names[idx] if idx < len(active_agent_names) else "unknown"
                )
                logger.error(
                    "Agent '%s' raised an exception (session=%s): %s",
                    agent_name,
                    session_id,
                    result,
                    exc_info=result,
                )
            else:
                agent_outputs.append(result)

        # Synthesize via Judge Agent
        from orchestrator.judge import JudgeAgent  # local import to avoid circular deps

        judge = JudgeAgent()
        final = await judge.synthesize(agent_outputs, event_type, payload)

        # Auto-ticket trigger: create ticket when confidence > 0.7 and issue_type signals a fault (Req 16)
        if float(final.get("confidence", 0)) > 0.7 and payload.get("issue_type") in (
            "hardware_fault",
            "escalation_needed",
        ):
            ticketing = self._agents.get("ticketing_agent")
            if ticketing:
                asyncio.create_task(
                    ticketing.run({**payload, **final}, session_id)
                )

        # Trigger escalation agent if confidence is below threshold (Req 17.1)
        if final.get("confidence", 1.0) < 0.5:
            escalation_agent = self._agents.get("escalation_agent")
            if escalation_agent is not None:
                try:
                    attempted = [
                        step
                        for output in agent_outputs
                        for step in output.get("troubleshooting_steps", [])
                    ]
                    escalation_result = await escalation_agent.run(
                        {
                            **payload,
                            "trigger_reason": "low_confidence",
                            "confidence_score": final.get("confidence", 0.0),
                            "attempted_actions": attempted,
                        },
                        session_id,
                    )
                    # Merge escalation content into the final result
                    final["escalate"] = True
                    if escalation_result.get("content"):
                        final["escalation_summary"] = escalation_result["content"]
                    # Stream escalation event separately
                    if websocket is not None:
                        try:
                            await websocket.send_text(
                                json.dumps(
                                    {
                                        "event": "escalation",
                                        "reason": "low_confidence",
                                        "summary": escalation_result.get("content", ""),
                                        "confidence": final.get("confidence", 0.0),
                                    }
                                )
                            )
                        except Exception as exc:  # noqa: BLE001
                            logger.warning(
                                "Failed to stream escalation to WebSocket (session=%s): %s",
                                session_id,
                                exc,
                            )
                except Exception as exc:  # noqa: BLE001
                    logger.error(
                        "EscalationAgent error (session=%s): %s", session_id, exc, exc_info=True
                    )

        # Stream final suggestion to WebSocket if a live connection is available (Req 9.6)
        if websocket is not None:
            try:
                await websocket.send_text(json.dumps({"event": "suggestion", **final}))
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "Failed to stream to WebSocket (session=%s): %s", session_id, exc
                )

        return final


# ── Singleton ────────────────────────────────────────────────────────────
orchestrator = OrchestratorService()
