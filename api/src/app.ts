// Express application (no listening here, so tests can drive it with Supertest).
import express from 'express';
import pinoHttp from 'pino-http';
import { config } from './config';
import { logger } from './platform/logger';
import { getContext } from './platform/context';
import { requestContext, securityHeaders, corsPolicy, apiLimiter, authLimiter, noStore } from './platform/security';
import { errorHandler, notFoundHandler } from './platform/errors';
import { healthRouter } from './platform/health';
import { measureRequests, metricsRouter } from './platform/metrics';
import { authenticate, requireRole } from './modules/auth/auth.middleware';
import { authRouter } from './modules/auth/auth.routes';
import { meRouter, businessRouter } from './modules/businesses/business.routes';
import { customerRouter } from './modules/customers/customer.routes';
import { productRouter, inventoryRouter } from './modules/products/product.routes';
import { photoRouter } from './modules/products/photos';
import { invoiceRouter } from './modules/invoices/invoice.routes';
import { paymentRouter } from './modules/payments/payment.module';
import { reminderRouter } from './modules/reminders/reminder.module';
import { reportRouter, dashboardRouter } from './modules/reports/report.routes';
import { voiceRouter } from './modules/voice/voice.routes';
import { auditRouter } from './modules/audit/audit.module';
import { chatRouter } from './modules/chat/chat.module';
import { voiceMessageRouter } from './modules/chat/voiceMessages';
import { billRouter } from './modules/bills/bill.module';
import { searchRouter } from './modules/search/search.routes';
import { orderRouter } from './modules/orders/order.routes';
import { portalRouter } from './modules/portal/portal.routes';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  app.use(requestContext);
  app.use(pinoHttp({
    logger,
    genReqId: () => getContext()?.requestId ?? '',
    // Log method, path (no query string) and status only — no bodies, no personal data.
    serializers: { req: (r) => ({ method: r.method, url: String(r.url).split('?')[0] }), res: (r) => ({ statusCode: r.statusCode }) },
    autoLogging: { ignore: (req) => req.url === '/health' },
  }));
  app.use(securityHeaders);
  app.use(noStore);            // every response, including 404s and health (ZAP 10049)
  app.use(corsPolicy);
  app.use(express.json({ limit: '100kb' }));
  app.use(measureRequests);
  app.use(healthRouter);
  app.use(metricsRouter);

  const v1 = express.Router();
  v1.use('/photos', photoRouter);   // before the request limit: one page shows many
  v1.use(apiLimiter);
  v1.use('/auth', authLimiter, authRouter);

  // Everything below requires a valid access token.
  v1.use(authenticate);
  v1.use('/me', meRouter);
  v1.use('/business', businessRouter);
  // Owner-only business modules (tenant-scoped through the plugin).
  const owner = requireRole('owner');
  v1.use('/customers', owner, customerRouter);
  v1.use('/chats', owner, chatRouter, voiceMessageRouter);
  v1.use('/products', owner, productRouter);
  v1.use('/inventory', owner, inventoryRouter);
  v1.use('/search', owner, searchRouter);
  v1.use('/bills', owner, billRouter);
  v1.use('/orders', owner, orderRouter);
  v1.use('/invoices', owner, invoiceRouter);
  v1.use('/payments', owner, paymentRouter);
  v1.use('/reminders', owner, reminderRouter);
  v1.use('/reports', owner, reportRouter);
  v1.use('/dashboard', owner, dashboardRouter);
  v1.use('/voice', owner, voiceRouter);
  v1.use('/audit', owner, auditRouter);
  v1.use('/portal', requireRole('customer'), portalRouter);

  app.use('/api/v1', v1);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
