// Test results are read from the JUnit XML that Vitest writes on every run — never typed by hand.
const fs = require('fs');
const path = require('path');
const { h2, p, table, pending } = require('../lib');

function readJunit(file) {
  const f = path.join(__dirname, '../../test_evidence', file);
  if (!fs.existsSync(f)) return null;
  const xml = fs.readFileSync(f, 'utf8');
  const suites = [...xml.matchAll(/<testsuite name="([^"]+)"[^>]*tests="(\d+)"[^>]*failures="(\d+)"[^>]*errors="(\d+)"[^>]*skipped="(\d+)"[^>]*time="([\d.]+)"/g)]
    .map((m) => ({ name: m[1], tests: +m[2], failures: +m[3], errors: +m[4], skipped: +m[5], time: +m[6] }));
  const stamp = fs.statSync(f).mtime.toISOString().replace('T', ' ').slice(0, 16);
  return { suites, stamp };
}

module.exports = () => {
  const api = readJunit('api-junit.xml');
  const out = [h2('Test results: unit, API, tenant isolation, end-to-end')];
  if (!api) return [...out, pending('API test run')];
  const total = api.suites.reduce((a, s) => a + s.tests, 0);
  const failed = api.suites.reduce((a, s) => a + s.failures + s.errors, 0);
  out.push(p(`The API suite runs with Vitest and Supertest against a real MongoDB 8 test database (awaaz_test) in Docker. Results below are read from the JUnit report of the run at ${api.stamp} UTC: ${total} tests, ${failed} failed.`));
  out.push(...table(['Test file', 'Kind', 'Tests', 'Failed', 'Time (s)'], api.suites.map((s) => [
    s.name, s.name.includes('/unit/') ? 'unit' : 'API (Supertest)', s.tests, s.failures + s.errors, s.time.toFixed(2),
  ]), [4, 2, 1, 1, 1], 'API test results (from JUnit report)'));
  out.push(p('tenantIsolation.test.ts is the tenant-isolation script required by the assignment. It contains seven checks: listing, reading by id, updating by id, a tenantId planted in the body, query and header, a query without tenant context, per-tenant uniqueness, and a forged token for another tenant.'));
  out.push(p('The suite also covers every catalogue action by voice (voice.test.ts), the Kafka transport against the real broker (integration/kafka.test.ts: topics and partitions, tenant id as key, independent consumer groups, idempotency on redelivery, retry then dead-letter topic, fail-fast when the broker is down), the Redis cache (cache.test.ts) and Socket.IO rooms (realtime.test.ts). The AI service has its own pytest suite for the mock engine and audio limits.'));
  const e2e = fs.existsSync(path.join(__dirname, '../../test_evidence/e2e-junit.xml')) ? fs.readFileSync(path.join(__dirname, '../../test_evidence/e2e-junit.xml'), 'utf8') : null;
  if (!e2e) { out.push(pending('Playwright end-to-end run')); return out; }
  const m = e2e.match(/<testsuites[^>]*tests="(\d+)"[^>]*failures="(\d+)"[^>]*errors="(\d+)"[^>]*time="([\d.]+)"/);
  const stamp = fs.statSync(path.join(__dirname, '../../test_evidence/e2e-junit.xml')).mtime.toISOString().replace('T', ' ').slice(0, 16);
  out.push(p(`End-to-end (Playwright, Chromium, against the Docker Compose stack, run at ${stamp} UTC): ${m ? `${m[1]} test, ${+m[2] + +m[3]} failed, ${(+m[4]).toFixed(1)} s` : 'see e2e-junit.xml'}. The test logs in as a new owner with the OTP from the API console, completes onboarding, adds a customer and issues a mock voice command ("Bilal bought 3 kg rice for 900 and he paid 400"), checks that no invoice exists before Confirm, confirms, and checks the bill (Rs 900, partly paid). A second browser context logged in as the customer receives the live notification and sees the bill. The screenshots in Chapter 4 are captured by this test.`));
  return out;
  return out;
};
