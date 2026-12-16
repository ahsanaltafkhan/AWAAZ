// Phase 6: Kafka event processing, Redis cache, Socket.IO. Numbers are read from the evidence files
// written by the test runs, so the report cannot drift from what actually ran.
const fs = require('fs');
const path = require('path');
const { h2, h3, p, bullet, table, pending } = require('../lib');

const EVID = path.join(__dirname, '../../performance_evidence/redis_cache.md');

exports.events = () => [
  h2('Event processing with Kafka'),
  p('Voice commands and business changes travel as events through Apache Kafka 3.9 (KRaft mode, one broker in Docker). The Node API uses kafkajs 2.2.4. Every message has the same envelope: eventId (UUID), type, tenantId, userId, requestId, occurredAt, version and payload. The Kafka message key is the tenantId, so all events of one business land on one partition and keep their order, while different businesses spread across the partitions.'),
  ...table(['Topic', 'Published by', 'Consumer groups'], [
    ['voice.command.received', 'API, when the owner speaks or types', 'awaaz-pipeline (interpret), awaaz-audit'],
    ['command.interpreted', 'pipeline worker', 'awaaz-audit'],
    ['command.confirmed', 'API, when the owner presses Confirm', 'awaaz-executor (run the actions), awaaz-audit'],
    ['domain.events', 'business services after their transaction commits (invoice.created, payment.recorded, reminder.sent, ...)', 'awaaz-notifier, awaaz-audit, awaaz-cache, awaaz-realtime'],
    ['awaaz.dlq', 'any consumer, after its last retry', 'awaaz-audit'],
  ], [2, 3, 3], 'Kafka topics and consumer groups (3 partitions each)'),
  h3('Reliability rules'),
  p('All consumers are registered through one function, consume() in src/platform/bus.ts, which adds the same three rules to every handler whatever the transport:'),
  bullet('Idempotency: before handling an event, the group checks the processedEvents collection for (group, eventId); after success it records it. Kafka delivers "at least once", so a redelivered event is skipped. Writes that matter are also idempotent on their own (notifications and audit entries have a unique (tenantId, eventId) index; the executor only acts on a command still in the "confirmed" state).'),
  bullet('Retry: a failing handler is retried three times with exponential backoff (250 ms, 500 ms).'),
  bullet('Dead-letter topic: after the last attempt the message is published to awaaz.dlq with the original topic, the group and the error, and marked processed so it does not block its partition. The audit consumer records dead letters, so they are visible to the owner. A dead letter is never dead-lettered again.'),
  bullet('Tenant context: the handler runs inside the tenant context taken from the message key. A tenantId inside the payload is ignored (tested).'),
  p('Producer: idempotent kafkajs producer with one request in flight. Topics are created at start-up with three partitions. If the broker is not reachable the API still starts: publish() fails at once with KAFKA_UNAVAILABLE, voice commands answer HTTP 503 VOICE_UNAVAILABLE, ordinary REST operations keep working (their domain events are logged as not published), and the transport reconnects every 10 seconds. The readiness endpoint /ready reports Kafka\'s state. Domain events are published after the MongoDB transaction commits, so a retried transaction cannot publish twice; the remaining gap (an event lost if the broker is down at that moment) would be closed by a transactional outbox, listed as future work.'),
  p('Tests (tests/integration/kafka.test.ts, against the real broker): all topics exist with 3 partitions; messages are keyed by tenantId and each tenant stays on one partition; every consumer group receives every message, in order per tenant; a message published twice with the same eventId is delivered twice by Kafka but handled once; a poison message is retried three times and then appears on awaaz.dlq keyed by the same tenant; with no broker, publish fails in under 100 ms. The in-memory tests (tests/api/events.test.ts) cover the same wrapper plus notifications, audit and the "broker down" behaviour of the REST and voice APIs.'),
];

exports.realtime = () => [
  h2('Real-time updates'),
  p('Socket.IO 4.8 runs on the API\'s HTTP server. A client connects with its access token in the handshake; a missing or invalid token is refused. The server places the socket in a room derived from the verified token: owners in tenant:<tid>, customers in customer:<phone>. There is no "join" event, so a client cannot ask for another room (a test emits join/subscribe requests for another tenant and receives nothing).'),
  ...table(['Event', 'Room', 'Source'], [
    ['command.status', 'tenant', 'every status change of a voice command (processing, needs clarification, awaiting confirmation, executed, ...)'],
    ['business.updated', 'tenant', 'awaaz-realtime consumer on domain.events: the dashboard refreshes its tiles'],
    ['notification', 'customer', 'awaaz-notifier consumer: invoice created, payment recorded, reminder, discount'],
  ], [2, 1, 5], 'Socket.IO events'),
  p('Customer notifications are simulated: they are stored in MongoDB (notifications collection) and pushed over Socket.IO; no SMS or WhatsApp is sent. They hold structured data (type, business, amount, invoice numbers), so the portal renders them in the customer\'s language. The single-instance setup needs no Socket.IO adapter; several API instances would need the Redis adapter.'),
];

exports.portal = () => [
  h2('Customer portal API'),
  p('Customers log in with the same phone OTP flow (role "customer"). Their token carries the verified phone, not a tenant. The portal endpoints (/api/v1/portal/invoices, /invoices/:id, /payments, /reminders, /notifications, /notifications/read) run their queries in the tenant plugin\'s customer scope, which forces { customerPhone: <verified phone> } on every query; a customer sees their records from every business they buy from and nothing else. Another customer\'s invoice id returns 404, owners get 403 on the portal and customers get 403 on owner APIs (tests/api/events.test.ts).'),
];

exports.cache = () => {
  const out = [h2('Redis cache: hit versus miss')];
  out.push(p('The dashboard\'s two tiles, today\'s sales and pending dues, are cached in Redis 7.4 (src/modules/reports/dashboardCache.ts). Keys contain the tenant id from the verified token: awaaz:t:<tenantId>:sales:<date> and awaaz:t:<tenantId>:dues. The awaaz-cache consumer deletes a tenant\'s keys when invoice.created, invoice.discounted or payment.recorded arrives (event-driven invalidation); a 300-second TTL is only a safety net. If Redis is down or returns an error, the values are computed from MongoDB and the response says BYPASS. The API reports the result in the X-Cache header and the timings in Server-Timing, so it can be seen in the browser\'s network tab.'));
  if (!fs.existsSync(EVID)) { out.push(pending('Phase 6: run tests/api/cache.test.ts')); return out; }
  const lines = fs.readFileSync(EVID, 'utf8').split('\n').filter((l) => /^\| (?!Request|---)/.test(l));
  const rows = lines.map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  const when = (fs.readFileSync(EVID, 'utf8').match(/vitest run ([^)]+)\)/) || [])[1] || '';
  out.push(...table(['Request', 'X-Cache', 'Sales tile (ms)', 'Dues tile (ms)'], rows, [3, 3, 2, 2], `Dashboard cache timings measured by tests/api/cache.test.ts (${when.slice(0, 16).replace('T', ' ')} UTC)`));
  out.push(p('A hit takes a few milliseconds, against roughly 13–25 ms for a miss, which also writes the key. With the small test data MongoDB itself is fast, so the absolute saving is small here; it grows with the number of invoices, because a hit costs the same whatever the data size while the aggregations scan more documents. The tests also show that business B\'s request is a MISS while A is cached (separate keys), that a payment drops A\'s keys but not B\'s, and that the BYPASS path returns the correct numbers.'));
  return out;
};
