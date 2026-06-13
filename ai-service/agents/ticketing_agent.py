"""
Ticketing Agent — auto-creates and manages support tickets.
Implements Requirement 16.
"""
from __future__ import annotations
import logging
from typing import Any
from tools.registry import tool_registry

logger = logging.getLogger(__name__)


class TicketingAgent:
    """Creates, updates, and closes support tickets via TicketTool."""

    async def create_ticket(
        self,
        session_id: str,
        issue_summary: str,
        transcript_excerpt: str = "",
        file_ids: list[str] | None = None,
        agent_id: str = "system",
        customer_id: str | None = None,
    ) -> dict:
        result = await tool_registry.execute(
            "ticket_tool",
            {
                "action": "create_ticket",
                "session_id": session_id,
                "title": issue_summary[:200],
                "description": f"{issue_summary}\n\nTranscript:\n{transcript_excerpt}",
                "agent_id": agent_id,
                "customer_id": customer_id,
            },
            session_id=session_id,
            agent_name="ticketing_agent",
        )
        return result.output if result.success else {"error": result.error}

    async def update_ticket(self, ticket_id: str, new_info: dict, session_id: str = "") -> dict:
        result = await tool_registry.execute(
            "ticket_tool",
            {"action": "update_ticket", "ticket_id": ticket_id, "data": new_info},
            session_id=session_id,
            agent_name="ticketing_agent",
        )
        return result.output if result.success else {"error": result.error}

    async def close_ticket(self, ticket_id: str, resolution_status: str = "resolved", session_id: str = "") -> dict:
        result = await tool_registry.execute(
            "ticket_tool",
            {
                "action": "close_ticket",
                "ticket_id": ticket_id,
                "status": resolution_status,
                "resolution": f"Closed with status: {resolution_status}",
            },
            session_id=session_id,
            agent_name="ticketing_agent",
        )
        return result.output if result.success else {"error": result.error}

    async def run(self, payload: dict, session_id: str) -> dict:
        """OrchestratorService entry point.

        Auto-trigger when:
          - support_agent confidence > 0.7 AND issue_type is 'hardware_fault' or 'escalation_needed'
        """
        issue_summary = payload.get("issue_summary", payload.get("content", "Support ticket"))
        transcript_excerpt = payload.get("transcript", payload.get("text", ""))[:500]
        agent_id = payload.get("agent_id", "system")
        customer_id = payload.get("customer_id")
        confidence = float(payload.get("confidence", 0.0))
        issue_type = payload.get("issue_type", "")

        # Only create ticket if conditions met
        if confidence < 0.7 and issue_type not in ("hardware_fault", "escalation_needed"):
            return {
                "agent": "ticketing_agent",
                "content": "Ticket conditions not met.",
                "confidence": confidence,
                "ticket_created": False,
            }

        result = await self.create_ticket(
            session_id=session_id,
            issue_summary=issue_summary,
            transcript_excerpt=transcript_excerpt,
            agent_id=agent_id,
            customer_id=customer_id,
        )

        ticket_id = result.get("ticket_id", "")

        # Link to CRM if customer_id provided
        if customer_id and ticket_id:
            await tool_registry.execute(
                "crm_tool",
                {"action": "get_customer_history", "customer_id": customer_id},
                session_id=session_id,
                agent_name="ticketing_agent",
            )

        return {
            "agent": "ticketing_agent",
            "content": f"Ticket created: {ticket_id}" if ticket_id else "Ticket creation failed.",
            "confidence": 0.9 if ticket_id else 0.0,
            "ticket_id": ticket_id,
            "ticket_created": bool(ticket_id),
        }


ticketing_agent = TicketingAgent()
