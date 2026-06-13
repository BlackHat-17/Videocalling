"""
CRMTool — MCP tool for accessing customer history and warranty data.

Supported actions:
  get_customer_history  Query tickets + sessions for a customer
  get_warranty_status   Return warranty info (stub — real CRM integration TBD)
"""
from __future__ import annotations

import logging

import psycopg2

from config import settings
from tools.base_tool import BaseTool

logger = logging.getLogger(__name__)


class CRMTool(BaseTool):
    # ── BaseTool properties ──────────────────────────────────────────────

    @property
    def name(self) -> str:
        return "crm_tool"

    @property
    def description(self) -> str:
        return (
            "Retrieve customer history (tickets and past sessions) and "
            "warranty status for a given customer ID."
        )

    @property
    def input_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["get_customer_history", "get_warranty_status"],
                    "description": "CRM operation to perform",
                },
                "customer_id": {
                    "type": "string",
                    "description": "UUID of the customer",
                },
            },
            "required": ["action", "customer_id"],
        }

    @property
    def output_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "tickets": {"type": "array", "items": {"type": "object"}},
                "sessions": {"type": "array", "items": {"type": "object"}},
                "warranty": {"type": "object"},
            },
        }

    # ── Execution ────────────────────────────────────────────────────────

    async def execute(self, params: dict) -> dict:
        action: str = params["action"]
        customer_id: str = params["customer_id"]

        if action == "get_customer_history":
            return self._get_customer_history(customer_id)
        if action == "get_warranty_status":
            return self._get_warranty_status(customer_id)

        raise ValueError(f"Unknown action: {action}")

    # ── Private helpers ──────────────────────────────────────────────────

    def _get_customer_history(self, customer_id: str) -> dict:
        """Fetch the customer's ticket and session history from PostgreSQL."""
        tickets: list[dict] = []
        sessions: list[dict] = []

        ticket_sql = """
            SELECT id, session_id, title, status, created_at, resolved_at
            FROM tickets
            WHERE customer_id = %s
            ORDER BY created_at DESC
            LIMIT 50
        """
        session_sql = """
            SELECT s.id, s.status, s.created_at, s.ended_at, s.duration_seconds
            FROM sessions s
            INNER JOIN session_participants sp ON sp.session_id = s.id
            WHERE sp.user_id = %s
            ORDER BY s.created_at DESC
            LIMIT 50
        """

        try:
            conn = psycopg2.connect(settings.DATABASE_URL)
            with conn:
                with conn.cursor() as cur:
                    # Tickets
                    cur.execute(ticket_sql, (customer_id,))
                    cols = [d[0] for d in cur.description]
                    tickets = [dict(zip(cols, row)) for row in cur.fetchall()]

                    # Sessions
                    cur.execute(session_sql, (customer_id,))
                    cols = [d[0] for d in cur.description]
                    sessions = [dict(zip(cols, row)) for row in cur.fetchall()]
            conn.close()
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to fetch customer history for %s: %s", customer_id, exc)

        # Convert non-serialisable types (e.g. datetime) to strings
        for record_list in (tickets, sessions):
            for record in record_list:
                for key, value in list(record.items()):
                    if hasattr(value, "isoformat"):
                        record[key] = value.isoformat()

        return {"tickets": tickets, "sessions": sessions}

    def _get_warranty_status(self, customer_id: str) -> dict:
        """Stub — returns mock warranty data.

        Replace with a real external CRM / ERP API call when available.
        """
        return {
            "customer_id": customer_id,
            "warranty": {
                "status": "active",
                "expires": "2026-01-01",
                "plan": "standard",
                "coverage": ["hardware", "software"],
            },
        }
