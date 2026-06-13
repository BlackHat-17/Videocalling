import Redis from "ioredis";
import { config } from "../shared/config";
import { logger } from "../shared/logger";

export const redis = new Redis(config.REDIS_URL, {
  lazyConnect: true,
  maxRetriesPerRequest: 3,
  retryStrategy: (times) => {
    if (times > 5) {
      logger.error({ service: "redis", message: "Redis connection failed after 5 attempts" });
      return null;
    }
    return Math.min(times * 100, 3000);
  },
});

redis.on("connect", () => {
  logger.info({ service: "redis", message: "Redis connected" });
});

redis.on("error", (err) => {
  logger.error({ service: "redis", message: "Redis error", error: err.message });
});

export default redis;
