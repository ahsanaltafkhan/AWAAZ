import http from 'node:http';
import { config } from './config';
import { createApp } from './app';
import { connectDb, disconnectDb, syncAllIndexes } from './platform/db';
import { getRedis, closeRedis } from './platform/redis';
import { logger } from './platform/logger';

async function main() {
  await connectDb();
  await syncAllIndexes();
  getRedis(); // connect in the background; the API works without it
  const server = http.createServer(createApp());
  server.listen(config.PORT, () => logger.info({ port: config.PORT, env: config.NODE_ENV }, 'api listening'));

  const shutdown = async (sig: string) => {
    logger.info({ sig }, 'shutting down');
    server.close();
    await closeRedis();
    await disconnectDb();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => { logger.fatal({ err }, 'startup failed'); process.exit(1); });
