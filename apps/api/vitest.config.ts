import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    fileParallelism: false,   // tests share one MongoDB test database
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      MONGO_URL: 'mongodb://localhost:27017/awaaz_test?directConnection=true',
      JWT_SECRET: 'test-jwt-secret-test-jwt-secret-0123456789',
      OTP_SECRET: 'test-otp-secret-test-otp-secret-0123456789',
      REDIS_URL: 'redis://localhost:6379/15',
    },
    reporters: ['default', 'junit'],
    outputFile: { junit: '../../docs/report/test_evidence/api-junit.xml' },
  },
});
