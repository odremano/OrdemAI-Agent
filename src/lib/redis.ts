import Redis from "ioredis";

let client: Redis | null | undefined;

export function getRedisClient(): Redis | null {
  if (client !== undefined) return client;

  const url = process.env.REDIS_URL;
  if (!url) {
    client = null;
    return client;
  }

  client = new Redis(url, {
    maxRetriesPerRequest: 2,
    lazyConnect: true,
  });

  client.on("error", (error) => {
    console.error("[redis] error:", error);
  });

  return client;
}
