// Prometheus metrics at GET /metrics: request counts and times, plus Node's memory and CPU.
import { Router, type RequestHandler } from 'express';
import { Histogram, collectDefaultMetrics, register } from 'prom-client';

collectDefaultMetrics();
const http = new Histogram({ name: 'http_request_duration_seconds', help: 'HTTP request time', labelNames: ['method', 'route', 'status'] });

export const measureRequests: RequestHandler = (req, res, next) => {
  const done = http.startTimer({ method: req.method });
  // The route pattern ("/:id"), never the real path, so no ids end up in the metrics.
  res.on('finish', () => done({ route: req.route ? `${req.baseUrl}${req.route.path}` : 'none', status: res.statusCode }));
  next();
};

export const metricsRouter = Router();
metricsRouter.get('/metrics', async (_req, res) => { res.type(register.contentType).send(await register.metrics()); });
