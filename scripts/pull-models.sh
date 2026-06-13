#!/bin/bash
echo "Pulling Ollama models..."
docker exec vs_ollama ollama pull llama3.2:3b
docker exec vs_ollama ollama pull nomic-embed-text
echo "Done."
