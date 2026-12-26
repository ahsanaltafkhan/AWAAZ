import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/env.ts', 'tests/setup.ts'],
    maxWorkers: 4,            // each worker has its own database (tests/env.ts)
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-jwt-secret-test-jwt-secret-0123456789',
      OTP_SECRET: 'test-otp-secret-test-otp-secret-0123456789',
      AI_PROVIDER: 'mock',
      VOICE_TEXT_INPUT: 'true',
      BUS: 'memory',
      BUS_RETRY_BASE_MS: '5',
    },
    reporters: ['default', 'junit'],
    outputFile: { junit: '../docs/report/test_evidence/api-junit.xml' },
  },
});
