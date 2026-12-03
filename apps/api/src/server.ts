import http from 'node:http';
import { createApp } from './app.js';
import { closeRedisConnection } from './cache/redis.js';
import { env } from './config/env.js';
import { initSocketServer, type SocketServerHandle } from './realtime/socketServer.js';
import { accountLifecycleService } from './services/accountLifecycleService.js';
import { logger } from './utils/logger.js';

const app = createApp();
const server = http.createServer(app);
let socketHandle: SocketServerHandle | null = null;

async function startServer(): Promise<void> {
  socketHandle = await initSocketServer(server);

  server.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        env: env.NODE_ENV,
        url: env.API_BASE_URL,
        socketPath: env.SOCKET_IO_PATH,
        socketAdapter: socketHandle?.adapterMode ?? 'memory',
      },
      `🚀 glup API server listening on port ${env.PORT}`,
    );
  });
}

void startServer().catch((err) => {
  logger.error({ err }, 'Fatal error while starting glup API server');
  process.exit(1);
});

// Periodic automated sweep for unpaid expired restaurant accounts (>14 days)
const UNPAID_PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
setInterval(() => {
  accountLifecycleService
    .purgeUnpaidExpiredRestaurants()
    .then((result) => {
      if (result.purgedCount > 0) {
        logger.info(
          { purgedCount: result.purgedCount, purged: result.purgedRestaurants },
          'Automated periodic sweep purged expired unpaid accounts',
        );
      }
    })
    .catch((err) => {
      logger.error({ err }, 'Automated periodic unpaid accounts sweep failed');
    });
}, UNPAID_PURGE_INTERVAL_MS).unref();

// Graceful Shutdown Handler
function handleShutdown(signal: string): void {
  logger.info(`Received ${signal}. Starting graceful shutdown...`);

  const forceTimer = setTimeout(() => {
    logger.error('Forceful shutdown due to timeout.');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  const finishShutdown = async () => {
    try {
      if (socketHandle) {
        await socketHandle.close();
        socketHandle = null;
      }
      await closeRedisConnection();
    } catch (err) {
      logger.warn({ err }, 'Non-fatal error closing real-time/Redis handles during shutdown');
    }

    server.close(() => {
      clearTimeout(forceTimer);
      logger.info('HTTP & Socket.IO server closed.');
      process.exit(0);
    });
  };

  void finishShutdown();
}

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));
