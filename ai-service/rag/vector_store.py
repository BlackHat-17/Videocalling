"""
pgvector-backed vector store for the RAG knowledge base (Task 14).

Uses psycopg2 with the pgvector adapter to store and query 384-dimensional
sentence-transformer embeddings in the `kb_chunks` PostgreSQL table.
"""
from __future__ import annotations

import json
import logging
from typing import Any

import psycopg2
import psycopg2.extras
from pgvector.psycopg2 import register_vector

from config import settings

logger = logging.getLogger(__name__)

# Similarity threshold: chunks with a cosine similarity below this value
# are considered non-relevant (Requirement 12.6 → trigger escalation).
SIMILARITY_THRESHOLD = 0.6


class VectorStore:
    """pgvector-backed semantic search store for kb_chunks."""

    def __init__(self) -> None:
        self._conn_str = settings.DATABASE_URL

    def _connect(self):
        """Open a new psycopg2 connection and register the vector type."""
        conn = psycopg2.connect(self._conn_str, cursor_factory=psycopg2.extras.RealDictCursor)
        register_vector(conn)
        return conn

    # ── Write path ────────────────────────────────────────────────────────

    def add_documents(
        self,
        chunks: list[str],
        embeddings: list[list[float]],
        metadata: list[dict],
        document_id: str,
    ) -> list[str]:
        """Insert text chunks with their vector embeddings into kb_chunks.

        Args:
            chunks:      Raw text content for each chunk.
            embeddings:  Pre-computed embedding vector for each chunk.
            metadata:    Per-chunk metadata dicts (must include `chunk_index`).
            document_id: UUID of the parent kb_documents row.

        Returns:
            List of inserted chunk UUIDs as strings.
        """
        ids: list[str] = []
        sql = """
            INSERT INTO kb_chunks
                (document_id, chunk_index, content, embedding, metadata)
            VALUES (%s, %s, %s, %s::vector, %s)
            RETURNING id
        """
        conn = self._connect()
        try:
            with conn:
                with conn.cursor() as cur:
                    for idx, (chunk, embedding, meta) in enumerate(
                        zip(chunks, embeddings, metadata)
                    ):
                        chunk_index = meta.get("chunk_index", idx)
                        cur.execute(
                            sql,
                            (
                                document_id,
                                chunk_index,
                                chunk,
                                embedding,
                                psycopg2.extras.Json({**meta, "document_id": document_id}),
                            ),
                        )
                        row = cur.fetchone()
                        ids.append(str(row["id"]))
        finally:
            conn.close()

        logger.info(
            "Inserted %d chunks for document_id=%s", len(ids), document_id
        )
        return ids

    # ── Read path ─────────────────────────────────────────────────────────

    def search(
        self,
        query_embedding: list[float],
        top_k: int = 5,
    ) -> list[dict]:
        """Semantic search using pgvector cosine distance operator (<=>).

        Returns up to `top_k` chunks whose cosine similarity to the query
        embedding meets the SIMILARITY_THRESHOLD (≥ 0.6).

        Each returned dict has keys: id, content, metadata, similarity.
        """
        sql = """
            SELECT
                id,
                content,
                metadata,
                1 - (embedding <=> %s::vector) AS similarity
            FROM kb_chunks
            ORDER BY embedding <=> %s::vector
            LIMIT %s
        """
        conn = self._connect()
        try:
            with conn.cursor() as cur:
                cur.execute(sql, (query_embedding, query_embedding, top_k))
                rows = cur.fetchall()
        finally:
            conn.close()

        results = []
        for row in rows:
            similarity = float(row["similarity"])
            if similarity >= SIMILARITY_THRESHOLD:
                results.append(
                    {
                        "id": str(row["id"]),
                        "content": row["content"],
                        "metadata": dict(row["metadata"]) if row["metadata"] else {},
                        "similarity": round(similarity, 4),
                    }
                )

        logger.debug(
            "search returned %d/%d chunks above threshold %.2f",
            len(results),
            len(rows),
            SIMILARITY_THRESHOLD,
        )
        return results


# ── Singleton instance ────────────────────────────────────────────────────
vector_store = VectorStore()
