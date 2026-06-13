"""
RAG retrieval and generation pipeline (Task 14).

retrieve_and_generate():
  1. Embed the query with sentence-transformers.
  2. Search the pgvector store for the top-k similar chunks.
  3. Build a context string from retrieved chunks.
  4. Send context + query to LLaMA 3.2 3B for synthesis.
  5. Return {answer, sources, confidence}.

Satisfies Requirement 12: Knowledge Agent (RAG).
"""
from __future__ import annotations

import logging

from llm.embeddings import embedding_client
from llm.llama_client import llama_client
from rag.vector_store import vector_store

logger = logging.getLogger(__name__)


async def retrieve_and_generate(query: str, top_k: int = 5) -> dict:
    """Retrieve relevant chunks and synthesize an answer with LLaMA 3.2 3B.

    Args:
        query:  The user's natural-language question.
        top_k:  Maximum number of chunks to retrieve (default 5).

    Returns a dict with keys:
        answer     — LLaMA-generated answer grounded in retrieved context.
        sources    — List of metadata dicts for each retrieved chunk.
        confidence — Average cosine similarity of the retrieved chunks
                     (rounded to 3 decimal places).
    """
    # 1. Embed query
    query_embedding = embedding_client.embed_text(query)

    # 2. Search vector store (already filters by similarity >= 0.6)
    chunks = vector_store.search(query_embedding, top_k)

    if not chunks:
        logger.info("retrieve_and_generate: no relevant chunks found for query=%r", query[:80])
        return {
            "answer": "No relevant information found.",
            "sources": [],
            "confidence": 0.0,
        }

    # 3. Build context
    context = "\n\n".join([c["content"] for c in chunks])

    # 4. LLaMA synthesis
    messages = [
        {
            "role": "system",
            "content": (
                "You are a helpful support assistant. "
                "Answer based only on the provided context. "
                "If the answer cannot be determined from the context, say so clearly."
            ),
        },
        {
            "role": "user",
            "content": f"Context:\n{context}\n\nQuestion: {query}",
        },
    ]

    try:
        response = await llama_client.chat(messages)
        answer = response.get("message", {}).get("content", "")
    except Exception as exc:
        logger.error("LLaMA synthesis failed: %s", exc)
        answer = "Unable to generate answer at this time."

    # 5. Average similarity as confidence
    avg_similarity = sum(c["similarity"] for c in chunks) / len(chunks)

    logger.info(
        "retrieve_and_generate: %d chunks, confidence=%.3f", len(chunks), avg_similarity
    )

    return {
        "answer": answer,
        "sources": [c["metadata"] for c in chunks],
        "confidence": round(avg_similarity, 3),
    }
