// What the voice pipeline needs from an AI provider. Three separate stages, always in this order:
//   transcribe (speech -> text in the owner's language) -> translate (-> English) -> understand (-> actions)
//
// Two providers implement it: geminiClient.ts (real speech, Google Gemini free tier) and
// mockClient.ts (no internet or key: typed sentences). AI_PROVIDER in .env picks one.
// The pipeline does not know which one is running, and the tests replace both with a fake.
import { config } from '../../config';
import type { Language } from '../businesses/business.model';
import { createGeminiClient } from './geminiClient';
import { mockClient } from './mockClient';

export interface PendingQuestion { actions: unknown[]; missing: string[]; question: string }
export interface AiClient {
  /** `clear` is false when there is no speech or it cannot be understood. Then the owner is asked again. */
  transcribe(wav: Buffer, language: Language): Promise<{ transcript: string; clear: boolean; model: string }>;
  translate(transcript: string, language: Language): Promise<{ english: string; model: string }>;
  /** Returns untrusted data. catalogue.ts checks it before anything else happens. */
  understand(input: { transcript: string; english: string; pending?: PendingQuestion }): Promise<{ intent: unknown; model: string }>;
}

let client: AiClient | null = null;
export const setAiClient = (c: AiClient) => { client = c; };
export const aiClient = (): AiClient => (client ??= config.AI_PROVIDER === 'gemini'
  ? createGeminiClient({ apiKey: config.GEMINI_API_KEY, models: config.geminiModels })
  : mockClient);
