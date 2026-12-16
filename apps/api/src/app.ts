// Express application (no listening here, so tests can drive it with Supertest).
import express from 'express';
import pinoHttp from 'pino-http';
import { logger } from './platform/logger';
import { getContext } from './platform/context';
import { requestContext, securityHeaders, corsPolicy, apiLimiter, authLimiter, noStore } from './platform/security';
import { errorHandler, notFoundHandler } from './platform/errors';
import { healthRouter } from './platform/health';
import { authenticate, requireRole } from './modules/auth/auth.middleware';
import { authRouter } from './modules/auth/auth.routes';
import { meRouter, businessRouter } from './modules/businesses/business.routes';
import { customerRouter } from './modules/customers/customer.routes';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(requestContext);
  app.use(pinoHttp({
    logger,
    genReqId: () => getContext()?.requestId ?? '',
    // Log method, path (no query string) and status only — no bodies, no personal data.
    serializers: { req: (r) => ({ method: r.method, url: String(r.url).split('?')[0] }), res: (r) => ({ statusCode: r.statusCode }) },
    autoLogging: { ignore: (req) => req.url === '/health' },
  }));
  app.use(securityHeaders);
  app.use(corsPolicy);
  app.use(express.json({ limit: '100kb' }));
  app.use(healthRouter);

  const v1 = express.Router();
  v1.use(apiLimiter, noStore);
  v1.use('/auth', authLimiter, authRouter);

  // Everything below requires a valid access token.
  v1.use(authenticate);
  v1.use('/me', meRouter);
  v1.use('/business', businessRouter);
  v1.use('/customers', requireRole('owner'), customerRouter);

  app.use('/api/v1', v1);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
