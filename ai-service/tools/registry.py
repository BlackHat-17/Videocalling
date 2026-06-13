"""
MCP Tool Registry — full implementation (Task 13).

Validates inputs against each tool's JSON Schema, enforces a 10-second
execution timeout, and records every invocation in the `tool_executions`
table.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any

import jsonschema
import psycopg2

from config import settings
from tools.base_tool import BaseTool

logger = logging.getLogger(__name__)


class ToolResult:
    """Encapsulates the outcome of a single tool execution."""

    def __init__(
        self,
        success: bool,
        output: dict,
        error: str | None = None,
        duration_ms: int = 0,
    ) -> None:
        self.success = success
        self.output = output
        self.error = error
        self.duration_ms = duration_ms


class ToolRegistry:
    """Central registry for all MCP tools.

    Tools are registered once at startup via :py:meth:`register` and are
    then available for execution by name via :py:meth:`execute`.
    """

    def __init__(self) -> None:
        self._tools: dict[str, BaseTool] = {}

    # ── Registration ────────────────────────────────────────────────────

    def register(self, tool: BaseTool) -> None:
        """Add *tool* to the registry, keyed on ``tool.name``."""
        self._tools[tool.name] = tool
        logger.info("Tool registered: %s", tool.name)

    def get(self, name: str) -> BaseTool | None:
        """Return the tool with the given *name*, or ``None``."""
        return self._tools.get(name)

    # ── Introspection ────────────────────────────────────────────────────

    def get_definitions(self) -> list[dict]:
        """Return MCP-style definitions for all registered tools."""
        return [
            {
                "name": t.name,
                "description": t.description,
                "inputSchema": t.input_schema,
                "outputSchema": t.output_schema,
            }
            for t in self._tools.values()
        ]

    # ── Execution ────────────────────────────────────────────────────────

    async def execute(
        self,
        tool_name: str,
        input_params: dict,
        session_id: str | None = None,
        agent_name: str | None = None,
    ) -> ToolResult:
        """Validate, execute, and record a tool call.

        Steps:
        1. Resolve the tool by name — unknown names return an error result.
        2. Validate *input_params* against the tool's ``input_schema``
           (JSON Schema).  Invalid params return a structured error.
        3. Execute with a 10-second timeout.
        4. Record the execution (success or failure) in ``tool_executions``.
        """
        tool = self._tools.get(tool_name)
        if not tool:
            result = ToolResult(False, {}, error=f"Tool '{tool_name}' not found")
            self._record_execution(tool_name, input_params, result, session_id, agent_name)
            return result

        # ── Input validation ────────────────────────────────────────────
        try:
            jsonschema.validate(input_params, tool.input_schema)
        except jsonschema.ValidationError as exc:
            result = ToolResult(False, {}, error=f"Input validation error: {exc.message}")
            self._record_execution(tool_name, input_params, result, session_id, agent_name)
            return result

        # ── Timed execution ─────────────────────────────────────────────
        start = time.time()
        try:
            output = await asyncio.wait_for(tool.execute(input_params), timeout=10.0)
            duration_ms = int((time.time() - start) * 1000)
            result = ToolResult(True, output, duration_ms=duration_ms)
        except asyncio.TimeoutError:
            duration_ms = 10_000
            result = ToolResult(
                False,
                {},
                error="Tool execution timed out (10s)",
                duration_ms=duration_ms,
            )
        except Exception as exc:  # noqa: BLE001
            duration_ms = int((time.time() - start) * 1000)
            result = ToolResult(False, {}, error=str(exc), duration_ms=duration_ms)

        # ── Audit log ───────────────────────────────────────────────────
        self._record_execution(tool_name, input_params, result, session_id, agent_name)
        return result

    # ── Private helpers ──────────────────────────────────────────────────

    def _record_execution(
        self,
        tool_name: str,
        input_params: dict,
        result: ToolResult,
        session_id: str | None,
        agent_name: str | None,
    ) -> None:
        """Persist a tool execution record to the ``tool_executions`` table.

        Failures are logged but never surfaced to callers — a DB write error
        must not prevent agents from receiving their tool result.
        """
        sql = """
            INSERT INTO tool_executions
                (session_id, agent_name, tool_name, input_params,
                 output, success, error_message, duration_ms)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """
        try:
            conn = psycopg2.connect(settings.DATABASE_URL)
            with conn:
                with conn.cursor() as cur:
                    cur.execute(
                        sql,
                        (
                            session_id,
                            agent_name,
                            tool_name,
                            json.dumps(input_params),
                            json.dumps(result.output),
                            result.success,
                            result.error,
                            result.duration_ms,
                        ),
                    )
            conn.close()
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to record tool execution: %s", exc)


# ── Singleton ────────────────────────────────────────────────────────────

tool_registry = ToolRegistry()
