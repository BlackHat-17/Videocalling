"""
Ollama / LLaMA 3.2 3B client.
Provides async chat, streaming, and embedding via the Ollama HTTP API.
"""
from __future__ import annotations

import json
import logging
from typing import AsyncGenerator, Any

import httpx

from config import settings

logger = logging.getLogger(__name__)


class LlamaClient:
    """Async httpx client for Ollama LLaMA 3.2 3B."""

    model: str = "llama3.2:3b"
    embed_model: str = "nomic-embed-text"

    def __init__(self, timeout: float = 60.0) -> None:
        base_url: str = settings.OLLAMA_URL
        self._client = httpx.AsyncClient(
            base_url=base_url,
            timeout=timeout,
        )
        logger.info("LlamaClient initialised — base_url=%s model=%s", base_url, self.model)

    # ── Chat ────────────────────────────────────────────────────────────

    async def chat(
        self,
        messages: list[dict[str, str]],
        tools: list[dict] | None = None,
    ) -> dict[str, Any]:
        """Standard (non-streaming) chat completion.

        Returns the full Ollama response dict.  If the model returns a
        tool-call response, the ``message.tool_calls`` field will be
        present and validated as JSON-parseable.

        Raises:
            httpx.HTTPStatusError: on non-2xx HTTP responses.
            httpx.ConnectError: when Ollama is unreachable.
        """
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "stream": False,
        }
        if tools:
            payload["tools"] = tools

        try:
            response = await self._client.post("/api/chat", json=payload)
            response.raise_for_status()
        except httpx.ConnectError as exc:
            logger.error("Cannot reach Ollama at %s: %s", settings.OLLAMA_URL, exc)
            raise
        except httpx.HTTPStatusError as exc:
            logger.error("Ollama chat HTTP error %s: %s", exc.response.status_code, exc.response.text)
            raise

        data = response.json()

        # Validate tool_calls are JSON-parseable when present
        tool_calls = data.get("message", {}).get("tool_calls")
        if tool_calls:
            for tc in tool_calls:
                raw = tc.get("function", {}).get("arguments")
                if isinstance(raw, str):
                    try:
                        json.loads(raw)
                    except json.JSONDecodeError as exc:
                        logger.warning("Tool call arguments are not valid JSON: %s — %s", raw, exc)

        return data

    # ── Streaming chat ──────────────────────────────────────────────────

    async def stream(
        self,
        messages: list[dict[str, str]],
    ) -> AsyncGenerator[str, None]:
        """Streaming chat — yields text content chunks as they arrive.

        Raises:
            httpx.ConnectError: when Ollama is unreachable.
        """
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "stream": True,
        }
        try:
            async with self._client.stream("POST", "/api/chat", json=payload) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    try:
                        chunk = json.loads(line)
                    except json.JSONDecodeError:
                        logger.warning("Non-JSON stream line: %r", line)
                        continue
                    if content := chunk.get("message", {}).get("content"):
                        yield content
        except httpx.ConnectError as exc:
            logger.error("Cannot reach Ollama (stream) at %s: %s", settings.OLLAMA_URL, exc)
            raise

    # ── Embeddings ──────────────────────────────────────────────────────

    async def embed(self, text: str) -> list[float]:
        """Generate a text embedding using nomic-embed-text.

        POSTs to ``/api/embeddings`` (the legacy Ollama endpoint) and
        returns the first embedding vector.

        Raises:
            httpx.ConnectError: when Ollama is unreachable.
            KeyError: if the response format is unexpected.
        """
        try:
            response = await self._client.post(
                "/api/embeddings",
                json={"model": self.embed_model, "prompt": text},
            )
            response.raise_for_status()
        except httpx.ConnectError as exc:
            logger.error("Cannot reach Ollama (embed) at %s: %s", settings.OLLAMA_URL, exc)
            raise
        except httpx.HTTPStatusError as exc:
            logger.error("Ollama embed HTTP error %s: %s", exc.response.status_code, exc.response.text)
            raise

        data = response.json()
        return data["embedding"]

    # ── Lifecycle ───────────────────────────────────────────────────────

    async def close(self) -> None:
        """Close the underlying httpx client."""
        await self._client.aclose()


# ── Singleton ───────────────────────────────────────────────────────────
llama_client = LlamaClient()
