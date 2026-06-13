"""
TicketTool — MCP tool for creating and managing support tickets.

Supported actions:
  create_ticket  INSERT a new ticket record
  update_ticket  UPDATE fields on an existing ticket
  close_ticket   Set status to closed/resolved and record resolved_at
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone

import psycopg2

from config import settings
from tools.base_tool import BaseTool

logger = logging.getLogger(__name__)


class TicketTool(BaseTool):
    # ── BaseTool properties ──────────────────────────────────────────────

    @property
    def name(self) -> str:
        return "ticket_tool"

    @property
    def description(self) -> str:
        return (
            "Create, update, or close support tickets in the PostgreSQL "
            "tickets table.  Used by the Ticketing and Escalation agents."
        )

    @property
    def input_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["create_ticket", "update_ticket", "close_ticket"],
                    "description": "Operation to perform",
                },
                # create_ticket params
                "session_id": {
                    "type": "string",
                    "description": "Session UUID (required for create_ticket)",
                },
                "title": {
                    "type": "string",
                    "description": "Short ticket title (required for create_ticket)",
                },
                "description": {
                    "type": "string",
                    "description": "Full issue description (required for create_ticket)",
                },
                "agent_id": {
                    "type": "string",
                    "description": "UUID of the handling agent (required for create_ticket)",
                },
                "customer_id": {
                    "type": "string",
                    "description": "UUID of the customer (optional for create_ticket)",
                },
                # update_ticket / close_ticket params
                "ticket_id": {
                    "type": "string",
                    "description": "UUID of the ticket to update or close",
                },
                "data": {
                    "type": "object",
                    "description": "Key-value pairs to update (for update_ticket)",
                },
                "resolution": {
                    "type": "string",
                    "description": "Resolution summary (for close_ticket)",
                },
                "status": {
                    "type": "string",
                    "enum": ["resolved", "escalated", "unresolved"],
                    "description": "Closing status (for close_ticket; defaults to resolved)",
                },
            },
            "required": ["action"],
        }

    @property
    def output_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "ticket_id": {"type": "string"},
                "success": {"type": "boolean"},
                "message": {"type": "string"},
            },
        }

    # ── Execution ────────────────────────────────────────────────────────

    async def execute(self, params: dict) -> dict:
        action: str = params["action"]

        if action == "create_ticket":
            return self._create_ticket(
                session_id=params["session_id"],
                title=params["title"],
                description=params["description"],
                agent_id=params["agent_id"],
                customer_id=params.get("customer_id"),
            )
        if action == "update_ticket":
            return self._update_ticket(
                ticket_id=params["ticket_id"],
                data=params["data"],
            )
        if action == "close_ticket":
            return self._close_ticket(
                ticket_id=params["ticket_id"],
                resolution=params.get("resolution", ""),
                status=params.get("status", "resolved"),
            )

        raise ValueError(f"Unknown action: {action}")

    # ── Private helpers ──────────────────────────────────────────────────

    def _create_ticket(
        self,
        session_id: str,
        title: str,
        description: str,
        agent_id: str,
        customer_id: str | None,
    ) -> dict:
        sql = """
            INSERT INTO tickets
                (session_id, title, description, agent_id, customer_id, status, created_at)
            VALUES
                (%s, %s, %s, %s, %s, 'open', NOW())
            RETURNING id
        """
        try:
            conn = psycopg2.connect(settings.DATABASE_URL)
            with conn:
                with conn.cursor() as cur:
                    cur.execute(sql, (session_id, title, description, agent_id, customer_id))
                    ticket_id = str(cur.fetchone()[0])
            conn.close()
            return {"ticket_id": ticket_id, "success": True, "message": "Ticket created"}
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to create ticket: %s", exc)
            return {"ticket_id": "", "success": False, "message": str(exc)}

    def _update_ticket(self, ticket_id: str, data: dict) -> dict:
        """Build a dynamic UPDATE statement from the supplied *data* dict."""
        allowed_columns = {
            "title", "description", "status", "resolution",
            "transcript_excerpt", "file_ids",
        }
        updates = {k: v for k, v in data.items() if k in allowed_columns}
        if not updates:
            return {"ticket_id": ticket_id, "success": False, "message": "No valid fields to update"}

        set_clause = ", ".join(f"{col} = %s" for col in updates)
        values = list(updates.values()) + [ticket_id]

        sql = f"UPDATE tickets SET {set_clause}, updated_at = NOW() WHERE id = %s"
        try:
            conn = psycopg2.connect(settings.DATABASE_URL)
            with conn:
                with conn.cursor() as cur:
                    cur.execute(sql, values)
            conn.close()
            return {"ticket_id": ticket_id, "success": True, "message": "Ticket updated"}
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to update ticket %s: %s", ticket_id, exc)
            return {"ticket_id": ticket_id, "success": False, "message": str(exc)}

    def _close_ticket(self, ticket_id: str, resolution: str, status: str) -> dict:
        sql = """
            UPDATE tickets
            SET status = %s,
                resolution = %s,
                resolved_at = NOW(),
                updated_at = NOW()
            WHERE id = %s
        """
        try:
            conn = psycopg2.connect(settings.DATABASE_URL)
            with conn:
                with conn.cursor() as cur:
                    cur.execute(sql, (status, resolution, ticket_id))
            conn.close()
            return {"ticket_id": ticket_id, "success": True, "message": f"Ticket closed as {status}"}
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to close ticket %s: %s", ticket_id, exc)
            return {"ticket_id": ticket_id, "success": False, "message": str(exc)}
