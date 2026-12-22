import Redis from "ioredis";
import { logger } from "@/utils/logger";

class RedisClient {
  private static instance: Redis;
  private constructor() {}

  public static getInstance() {
    if (!RedisClient.instance) {
      RedisClient.instance = process.env.REDIS_URL
        ? new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: null })
        : new Redis({ maxRetriesPerRequest: null });

      RedisClient.instance.once("connect", () => logger.info("Redis connected"));
      RedisClient.instance.once("error", (err) => logger.error({ err }, "Redis error"));
    }

    return RedisClient.instance;
  }
}

export const redis = RedisClient.getInstance();
