"""
RecordingTool — MCP tool for controlling session recordings.

Delegates start / stop / get operations to the API service recording
endpoints via httpx.

Supported actions:
  start  POST /api/recordings/start  { session_id }
  stop   POST /api/recordings/stop   { session_id }
  get    GET  /api/recordings/{session_id}
"""
from __future__ import annotations

import logging

import httpx

from config import settings
from tools.base_tool import BaseTool

logger = logging.getLogger(__name__)


class RecordingTool(BaseTool):
    # ── BaseTool properties ──────────────────────────────────────────────

    @property
    def name(self) -> str:
        return "recording_tool"

    @property
    def description(self) -> str:
        return (
            "Start, stop, or query a recording for a session. "
            "Delegates to the recording API endpoints."
        )

    @property
    def input_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["start", "stop", "get"],
                    "description": "Recording action to perform",
                },
                "session_id": {
                    "type": "string",
                    "description": "UUID of the session",
                },
            },
            "required": ["action", "session_id"],
        }

    @property
    def output_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "data": {"description": "API response payload"},
                "status_code": {"type": "integer"},
            },
        }

    # ── Execution ────────────────────────────────────────────────────────

    async def execute(self, params: dict) -> dict:
        action: str = params["action"]
        session_id: str = params["session_id"]

        async with httpx.AsyncClient(timeout=8.0) as client:
            if action == "start":
                response = await client.post(
                    f"{settings.API_SERVICE_URL}/api/recordings/start",
                    json={"sessionId": session_id},
                )
            elif action == "stop":
                response = await client.post(
                    f"{settings.API_SERVICE_URL}/api/recordings/stop",
                    json={"sessionId": session_id},
                )
            else:  # get
                response = await client.get(
                    f"{settings.API_SERVICE_URL}/api/recordings/{session_id}"
                )

            response.raise_for_status()
            return {"data": response.json(), "status_code": response.status_code}
