"""
Vision Agent — analyzes images/frames for device faults and issues.

Implements Requirement 11: wraps VisionTool to provide a consistent
agent interface compatible with the OrchestratorService.
"""
from __future__ import annotations

import logging
from typing import Any

from tools.vision_tool import VisionTool

logger = logging.getLogger(__name__)


class VisionAgent:
    """Agent that delegates to VisionTool for image/frame analysis.

    Provides two entry points:
    - :py:meth:`analyze` — called directly with pre-extracted arguments.
    - :py:meth:`run` — called by the OrchestratorService with a raw payload dict.
    """

    def __init__(self) -> None:
        self._tool = VisionTool()

    async def analyze(
        self,
        image_data_b64: str,
        session_id: str,
        participant_id: str | None = None,
    ) -> dict[str, Any]:
        """Run the vision pipeline on a base64-encoded image.

        Args:
            image_data_b64: Base64-encoded JPEG or PNG image.
            session_id:     Active session identifier (for logging / context).
            participant_id: Optional participant whose frame is being analysed.

        Returns:
            Vision tool result dict augmented with ``agent`` and ``content`` keys.
        """
        logger.info(
            "VisionAgent.analyze called (session=%s participant=%s)",
            session_id,
            participant_id,
        )

        result = await self._tool.execute(
            {"image_data": image_data_b64, "analysis_type": "full"}
        )

        # Standardise the output so it looks like any other agent response
        result["agent"] = "vision_agent"
        result["content"] = result.get("interpretation") or "Vision analysis complete."
        return result

    async def run(self, payload: dict[str, Any], session_id: str) -> dict[str, Any]:
        """OrchestratorService entry point.

        Accepts the raw event payload forwarded by the orchestrator for
        ``frame_captured`` events.  Both camelCase and snake_case key variants
        are supported for compatibility with different callers.

        Args:
            payload:    Event payload; expected keys: ``frameData`` /
                        ``frame_data`` and optionally ``participantId`` /
                        ``participant_id``.
            session_id: Active session identifier.

        Returns:
            Vision analysis dict or an empty-result dict when no frame data
            is provided.
        """
        frame_data: str = payload.get("frameData") or payload.get("frame_data", "")
        participant_id: str | None = payload.get("participantId") or payload.get(
            "participant_id"
        )

        if not frame_data:
            logger.warning("VisionAgent.run: no frame data in payload (session=%s)", session_id)
            return {
                "agent": "vision_agent",
                "content": "No frame data provided.",
                "confidence": 0.0,
                "detected_objects": [],
                "detected_faults": [],
                "bounding_boxes": [],
            }

        return await self.analyze(frame_data, session_id, participant_id)


# ── Singleton ────────────────────────────────────────────────────────────
vision_agent = VisionAgent()
