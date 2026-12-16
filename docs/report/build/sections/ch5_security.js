// Chapter 5 sections 5.1–5.3: written from the implemented code (apps/api/src) in Phase 3.
const { h2, h3, p, bullet, table, code } = require('../lib');

module.exports = () => [
  h2('Authentication: OTP and JWT'),
  p('Owners and customers log in with a phone number only. The number is normalised to E.164 (+923XXXXXXXXX) and a six-digit code is generated with a cryptographically secure generator. The code itself is never stored: the server keeps an HMAC-SHA256 of phone, role and code, so a database leak does not reveal live codes.'),
  ...table(['Control', 'Implementation', 'Value'], [
    ['Code length / generator', 'crypto.randomInt, zero-padded', '6 digits'],
    ['Storage', 'otpRecords.codeHash = HMAC-SHA256(OTP_SECRET, phone:role:code)', 'hash only'],
    ['Expiry', 'expiresAt checked on verify + MongoDB TTL index deletes old codes', '5 minutes'],
    ['Attempts', 'attempts counter; record deleted when exceeded', '5 wrong tries'],
    ['Single use', 'record deleted on success', '—'],
    ['Rate limit per phone', 'Redis INCR counter (memory fallback)', '3 codes / 10 min'],
    ['Rate limit per IP', 'express-rate-limit on /auth', '30 requests / 10 min'],
    ['Comparison', 'crypto.timingSafeEqual', 'constant time'],
    ['Delivery', 'OtpSender interface: ConsoleOtpSender (dev), MemoryOtpSender (tests), SmsOtpSender placeholder', 'no real SMS'],
  ], [2, 5, 2], 'OTP security controls'),
  ...code(`export interface OtpSender { send(phone: string, code: string): Promise<void>; }
export class ConsoleOtpSender implements OtpSender {
  async send(phone: string, code: string) {
    console.log(\`[DEV OTP] \${maskPhone(phone)} -> \${code}\`);   // dev only, never in log files
  }
}`),
  p('A new owner phone number creates a new business, which becomes the tenant. Onboarding then asks only for the language (shown in each language\'s own script) and the business name, which arrives as the transcript of the owner\'s speech. A customer login never creates a business.'),
  p('After a successful code the API issues a short-lived JWT access token and an opaque refresh token. The access token is signed with HS256 and verified with the algorithm pinned, the issuer and audience checked and the expiry enforced. Owners carry tid (their business id); customers carry their verified phone, which scopes the customer portal.'),
  ...table(['Token', 'Format', 'Lifetime', 'Notes'], [
    ['Access', 'JWT HS256 {sub, role, tid | phone}, iss, aud, exp', '15 min', 'algorithms: [HS256] only, so alg=none and other algorithms are rejected'],
    ['Refresh', '32 random bytes (base64url); only SHA-256 stored', '7 days', 'rotated on every use; reuse of an old token revokes the whole token family'],
  ], [1.2, 3.5, 1, 3.5], 'Token design'),
  p('Role-based access control is a small middleware, requireRole(\'owner\'), placed in front of every owner router. Customers receive 403 on owner endpoints; the customer portal routes (Phase 7) require the customer role.'),

  h2('Tenant isolation design'),
  p('All businesses share one MongoDB database. Every tenant-owned collection has a tenantId field, and isolation is enforced in exactly one place: a Mongoose plugin (apps/api/src/modules/tenancy/tenantPlugin.ts) applied to every tenant-owned schema. Business code never passes a tenant id; it cannot forget to filter, because the plugin filters for it.'),
  ...numberedList([
    'authenticate verifies the JWT and writes { userId, role, tenantId } into an AsyncLocalStorage context. The tenant id comes only from the verified token; a tenantId in a body, query string or header is never read, and zod schemas strip unknown fields.',
    'For every query, update, delete, count and aggregate, the plugin adds { tenantId: ctx.tenantId } to the filter (or a $match stage at the start of the pipeline).',
    'For every saved or inserted document it stamps tenantId from the context and refuses a document that names a different tenant.',
    'It fails closed: if there is no tenant in the context, the operation throws TENANT_CONTEXT_MISSING instead of returning unfiltered data.',
    'A filter naming another tenant, or an update that tries to change tenantId, is refused (CROSS_TENANT_QUERY / CROSS_TENANT_UPDATE); bulkWrite and estimatedDocumentCount, which cannot be filtered safely, are refused.',
    'Kafka workers run each event inside runWithTenant(event.tenantId), taken from the message key, and Socket.IO rooms are joined by the server from the token (Phase 6).',
  ]),
  ...code(`for (const op of QUERY_OPS) {
  schema.pre(op, function () {
    const filter = requiredFilter(name, scope, schema); // throws if no tenant in context
    if (existing.tenantId && String(existing.tenantId) !== String(filter.tenantId))
      throw new AppError(403, 'CROSS_TENANT_QUERY', ...);
    this.where(filter);
  });
}`),
  p('Uniqueness rules are per tenant through compound indexes, for example { tenantId: 1, phone: 1 } on customers: two businesses may both have a customer with the same phone number, but one business cannot have it twice. Cross-tenant reads by id return 404 rather than 403, so the existence of another tenant\'s record is not revealed.'),
  p('The only access path that is not a tenant filter is the customer portal: a query with the option { scope: \'customer\' } is allowed only for a customer login and is forced to { customerPhone: <verified phone> }.'),

  h2('Security hardening'),
  ...table(['Area', 'Measure'], [
    ['HTTP headers', 'helmet: strict CSP (default-src \'none\', frame-ancestors \'none\'), HSTS, X-Content-Type-Options nosniff, X-Frame-Options, Referrer-Policy no-referrer; X-Powered-By removed'],
    ['CORS', 'allow-list from CORS_ORIGINS (only the web app origin); other origins receive no Access-Control-Allow-Origin header'],
    ['Rate limiting', 'per IP: 300 requests/min on the API, 30 per 10 min on /auth; per phone: 3 OTPs per 10 min'],
    ['Input validation', 'zod schema on every route; unknown keys stripped; Express 5 simple query parser; JSON body limit 100 kB; operator objects such as { "$gt": "" } rejected'],
    ['Audio uploads', 'size and duration limits, MIME allow-list (Phase 5)'],
    ['Secrets', 'only in environment variables (.env, git-ignored); the API refuses to start without JWT_SECRET and OTP_SECRET of at least 32 characters'],
    ['Logs', 'structured JSON (pino) with a requestId on every line; phone numbers redacted or masked (+92300****567); authorization headers and tokens redacted; no request bodies logged'],
    ['Caching', 'Cache-Control: no-store on all API responses'],
  ], [1.4, 6], 'Security hardening measures'),
];

function numberedList(items) {
  const { numbered } = require('../lib');
  return items.map((t) => numbered(t));
}
