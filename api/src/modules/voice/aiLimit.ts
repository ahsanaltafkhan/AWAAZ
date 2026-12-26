// All shops share one free Gemini quota. AI_DAILY_LIMIT keeps visitors of an online demo from using it up.
// The count is in Redis and starts again each day (Pakistan time).
import { config } from '../../config';
import { AppError } from '../../platform/errors';
import { hitCounter } from '../../platform/redis';
import { pktDate } from '../../platform/time';

export async function countAiRequest() {
  if (!config.AI_DAILY_LIMIT) return;
  if (await hitCounter(`ai:requests:${pktDate()}`, 2 * 86_400) > config.AI_DAILY_LIMIT) {
    throw new AppError(429, 'AI_QUOTA', 'The AI limit for today is used up. Please try again tomorrow.');
  }
}
