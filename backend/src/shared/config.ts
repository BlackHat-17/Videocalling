/**
 * Centralised environment configuration.
 * All services import from here so env var names stay consistent.
 */
export const config = {
  NODE_ENV: process.env.NODE_ENV ?? "development",
  PORT: parseInt(process.env.PORT ?? "4000", 10),
  SIGNALING_PORT: parseInt(process.env.SIGNALING_PORT ?? "4001", 10),

  // PostgreSQL
  DATABASE_URL:
    process.env.DATABASE_URL ??
    `postgresql://${process.env.POSTGRES_USER ?? "vsuser"}:${process.env.POSTGRES_PASSWORD ?? "vspassword"}@postgres:5432/${process.env.POSTGRES_DB ?? "videosupport"}`,

  // Redis
  REDIS_URL: process.env.REDIS_URL ?? "redis://redis:6379",

  // MinIO
  MINIO_ENDPOINT: process.env.MINIO_ENDPOINT ?? "minio",
  MINIO_PORT: parseInt(process.env.MINIO_PORT ?? "9000", 10),
  MINIO_USE_SSL: process.env.MINIO_USE_SSL === "true",
  MINIO_ACCESS_KEY: process.env.MINIO_ACCESS_KEY ?? "minioadmin",
  MINIO_SECRET_KEY: process.env.MINIO_SECRET_KEY ?? "minioadmin",

  // JWT
  JWT_SECRET: process.env.JWT_SECRET ?? "changeme_jwt_secret",
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET ?? "changeme_refresh_secret",
  JWT_ACCESS_EXPIRY: "24h",
  JWT_REFRESH_EXPIRY: "7d",

  // mediasoup
  MEDIASOUP_ANNOUNCED_IP: process.env.MEDIASOUP_ANNOUNCED_IP ?? "127.0.0.1",
  RTC_MIN_PORT: parseInt(process.env.RTC_MIN_PORT ?? "10000", 10),
  RTC_MAX_PORT: parseInt(process.env.RTC_MAX_PORT ?? "10100", 10),

  // Ollama
  OLLAMA_URL: process.env.OLLAMA_URL ?? "http://ollama:11434",
} as const;
