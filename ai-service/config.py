"""
Centralised settings for the AI service.
Values are read from environment variables (with sensible defaults).
"""
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    DATABASE_URL: str = "postgresql://vsuser:vspassword@postgres:5432/videosupport"
    REDIS_URL: str = "redis://redis:6379"
    OLLAMA_URL: str = "http://ollama:11434"
    MINIO_ENDPOINT: str = "minio:9000"
    MINIO_ACCESS_KEY: str = "minioadmin"
    MINIO_SECRET_KEY: str = "minioadmin"
    API_SERVICE_URL: str = "http://api:4000"
    PORT: int = 4004
    LOG_LEVEL: str = "INFO"
    WHISPER_MODEL: str = "base"

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
