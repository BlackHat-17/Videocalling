"""
Seed script — ingest sample knowledge base documents into pgvector (Task 14).

Run from the ai-service directory:
    python scripts/seed_kb.py

The script reads every .txt file in ai-service/data/kb/ and ingests it into
the kb_documents + kb_chunks tables using the document ingestion pipeline.
"""
from __future__ import annotations

import asyncio
import sys
from pathlib import Path

# Add the ai-service root to sys.path so imports resolve correctly when the
# script is run directly (not as part of the installed package).
_SERVICE_ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(_SERVICE_ROOT))

from rag.document_ingestion import ingest_text  # noqa: E402


async def main() -> None:
    kb_dir = Path(__file__).parent.parent / "data" / "kb"

    if not kb_dir.exists():
        print(f"ERROR: Knowledge base directory not found: {kb_dir}")
        sys.exit(1)

    txt_files = list(kb_dir.glob("*.txt"))
    if not txt_files:
        print(f"No .txt files found in {kb_dir}")
        return

    print(f"Found {len(txt_files)} document(s) to ingest:")

    loop = asyncio.get_event_loop()
    for txt_file in txt_files:
        print(f"  Ingesting {txt_file.name} ...", end=" ", flush=True)
        try:
            text = txt_file.read_text(encoding="utf-8")
            # ingest_text is synchronous; run in executor to avoid blocking
            doc_id = await loop.run_in_executor(
                None,
                ingest_text,
                text,
                {"source": txt_file.name, "type": "troubleshooting_guide"},
            )
            print(f"OK — doc_id: {doc_id}")
        except Exception as exc:
            print(f"FAILED — {exc}")

    print("\nKnowledge base seeding complete.")


if __name__ == "__main__":
    asyncio.run(main())
