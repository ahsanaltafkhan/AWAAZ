// Test files run side by side. Every worker gets its own MongoDB and Redis database, so they never see each other's data.
// This file must stay first in vitest.config.ts: config.ts reads these values when it is imported.
const worker = Number(process.env.VITEST_POOL_ID ?? 1);
process.env.MONGO_URL = `mongodb://localhost:27017/kiryana_test_${worker}?directConnection=true`;
process.env.REDIS_URL = `redis://localhost:6379/${16 - worker}`;
process.env.AUDIO_DIR = `../.cache/tmp/test-audio-${worker}`;
process.env.PHOTO_DIR = `../.cache/tmp/test-photos-${worker}`;
process.env.SPEECH_DIR = `../.cache/tmp/test-speech-${worker}`;
export {};
