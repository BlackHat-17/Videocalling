# ── Base Python image ─────────────────────────────────────────────────
FROM python:3.11 AS base

# System dependencies for OpenCV, PyMuPDF, psycopg2
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender-dev \
    libgomp1 \
    libgl1 \
    gcc \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python dependencies (split for cache efficiency)
COPY requirements.txt ./

RUN pip install --upgrade pip setuptools wheel

RUN pip install --no-cache-dir -r requirements.txt


# ── Production image ──────────────────────────────────────────────────
FROM base AS production
COPY . .
EXPOSE 4004
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "4004", "--workers", "2"]
