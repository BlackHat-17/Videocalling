"""
Sentence-transformer embedding utilities (Task 14 — RAG Knowledge Base).

Uses the all-MiniLM-L6-v2 model which produces 384-dimensional embeddings,
matching the `vector(384)` column in the kb_chunks table.
"""
from __future__ import annotations

import logging

import numpy as np
from sentence_transformers import SentenceTransformer

logger = logging.getLogger(__name__)


class EmbeddingClient:
    """Wrapper around SentenceTransformer for synchronous text embedding."""

    MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"

    def __init__(self) -> None:
        logger.info("Loading embedding model: %s", self.MODEL_NAME)
        self._model = SentenceTransformer(self.MODEL_NAME)
        logger.info("Embedding model loaded successfully")

    def embed_text(self, text: str) -> list[float]:
        """Embed a single text string and return as a Python float list."""
        return self._model.encode(text, convert_to_numpy=True).tolist()

    def embed_batch(self, texts: list[str]) -> list[list[float]]:
        """Embed multiple texts in a single forward pass for efficiency."""
        return self._model.encode(texts, convert_to_numpy=True).tolist()


# ── Singleton instance ───────────────────────────────────────────────────
embedding_client = EmbeddingClient()


# ── Convenience module-level functions (backwards compat) ────────────────

def embed_text(text: str) -> list[float]:
    """Module-level convenience wrapper for embedding a single text."""
    return embedding_client.embed_text(text)


def embed_batch(texts: list[str]) -> list[list[float]]:
    """Module-level convenience wrapper for batch embedding."""
    return embedding_client.embed_batch(texts)
