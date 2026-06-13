"""
KnowledgeSearchTool — MCP tool for semantic knowledge base search (Task 14).

Embeds the incoming query using the sentence-transformer model, runs a
cosine-similarity search against the pgvector store, and returns the top
matching chunks together with their source metadata and similarity scores.

Satisfies:
  Requirement 12.3  — top-5 semantic search
  Requirement 18.1  — MCP tool interface (name, description, input/output schema)
"""
from __future__ import annotations

import logging

from llm.embeddings import embedding_client
from rag.vector_store import vector_store
from tools.base_tool import BaseTool

logger = logging.getLogger(__name__)


class KnowledgeSearchTool(BaseTool):
    """Semantic search over the RAG knowledge base."""

    # ── BaseTool properties ──────────────────────────────────────────────

    @property
    def name(self) -> str:
        return "knowledge_search_tool"

    @property
    def description(self) -> str:
        return (
            "Search the support knowledge base using semantic similarity. "
            "Returns the most relevant document chunks with source references "
            "and similarity scores."
        )

    @property
    def input_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "The search query to look up in the knowledge base.",
                },
                "top_k": {
                    "type": "integer",
                    "default": 5,
                    "minimum": 1,
                    "maximum": 20,
                    "description": "Maximum number of chunks to return (default: 5).",
                },
            },
            "required": ["query"],
        }

    @property
    def output_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "chunks": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Text content of the matching chunks.",
                },
                "sources": {
                    "type": "array",
                    "items": {"type": "object"},
                    "description": "Metadata for each matching chunk.",
                },
                "similarity_scores": {
                    "type": "array",
                    "items": {"type": "number"},
                    "description": "Cosine similarity scores for each chunk.",
                },
                "found": {
                    "type": "boolean",
                    "description": "Whether any relevant chunks were found.",
                },
            },
            "required": ["chunks", "sources", "similarity_scores", "found"],
        }

    # ── Execution ────────────────────────────────────────────────────────

    async def execute(self, params: dict) -> dict:
        """Embed the query and search the vector store.

        Returns a dict with keys: chunks, sources, similarity_scores, found.
        """
        query: str = params["query"]
        top_k: int = params.get("top_k", 5)

        logger.info(
            "KnowledgeSearchTool: query=%r top_k=%d", query[:80], top_k
        )

        # Embed the query (synchronous — runs in the thread pool via the
        # calling registry's asyncio.wait_for wrapper)
        query_embedding = embedding_client.embed_text(query)

        # Semantic search with similarity threshold filtering
        results = vector_store.search(query_embedding, top_k=top_k)

        if not results:
            logger.info("KnowledgeSearchTool: no results above threshold for query=%r", query[:80])
            return {
                "chunks": [],
                "sources": [],
                "similarity_scores": [],
                "found": False,
            }

        chunks = [r["content"] for r in results]
        sources = [r["metadata"] for r in results]
        scores = [r["similarity"] for r in results]

        logger.info(
            "KnowledgeSearchTool: found %d chunks, top score=%.3f",
            len(chunks),
            scores[0] if scores else 0.0,
        )

        return {
            "chunks": chunks,
            "sources": sources,
            "similarity_scores": scores,
            "found": True,
        }
