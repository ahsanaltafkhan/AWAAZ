import { Router } from 'express';
import mongoose from 'mongoose';
import { redisReady } from './redis';

export const healthRouter = Router();
const startedAt = new Date();

// Liveness: the process is up.
healthRouter.get('/health', (_req, res) => { res.json({ status: 'ok', uptimeSec: Math.round(process.uptime()), startedAt }); });

// Readiness: MongoDB is required; Redis/Kafka are optional (the API degrades instead of failing).
healthRouter.get('/ready', (_req, res) => {
  const mongo = mongoose.connection.readyState === 1;
  const deps = { mongo: mongo ? 'up' : 'down', redis: redisReady() ? 'up' : 'down (cache bypassed)' };
  res.status(mongo ? 200 : 503).json({ status: mongo ? 'ready' : 'not_ready', deps });
});
