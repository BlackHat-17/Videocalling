"""
SessionTool — MCP tool for retrieving session data from the API service.

Supported actions:
  get_session      GET /api/sessions/{session_id}
  get_participants GET /api/sessions/{session_id}/participants
  get_chat         GET /api/sessions/{session_id}/chat
"""
from __future__ import annotations

import logging

import httpx

from config import settings
from tools.base_tool import BaseTool

logger = logging.getLogger(__name__)


class SessionTool(BaseTool):
    # ── BaseTool properties ──────────────────────────────────────────────

    @property
    def name(self) -> str:
        return "session_tool"

    @property
    def description(self) -> str:
        return (
            "Retrieve session information from the API service. "
            "Supports fetching the session record, its participants, "
            "or its full chat history."
        )

    @property
    def input_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "session_id": {
                    "type": "string",
                    "description": "UUID of the target session",
                },
                "action": {
                    "type": "string",
                    "enum": ["get_session", "get_participants", "get_chat"],
                    "description": "Which aspect of the session to retrieve",
                },
            },
            "required": ["session_id", "action"],
        }

    @property
    def output_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "data": {
                    "description": "The response payload from the API service",
                },
                "status_code": {"type": "integer"},
            },
        }

    # ── Execution ────────────────────────────────────────────────────────

    async def execute(self, params: dict) -> dict:
        session_id: str = params["session_id"]
        action: str = params["action"]

        url_map = {
            "get_session": f"{settings.API_SERVICE_URL}/api/sessions/{session_id}",
            "get_participants": f"{settings.API_SERVICE_URL}/api/sessions/{session_id}/participants",
            "get_chat": f"{settings.API_SERVICE_URL}/api/sessions/{session_id}/chat",
        }

        url = url_map[action]

        async with httpx.AsyncClient(timeout=8.0) as client:
            response = await client.get(url)
            response.raise_for_status()
            return {"data": response.json(), "status_code": response.status_code}
