import request from 'supertest';
import { createApp } from '../src/app';
import { otpSender, type MemoryOtpSender } from '../src/modules/auth/otpSender';

export const app = createApp();
export const sentCodes = otpSender as MemoryOtpSender;

let seq = 1000000;
/** A fresh, valid, unique Pakistani mobile number for each call. */
export const newPhone = () => `0300${String(seq++).padStart(7, '0')}`;
export const e164 = (local: string) => `+92${local.slice(1)}`;

export async function login(role: 'owner' | 'customer', phone = newPhone()) {
  await request(app).post('/api/v1/auth/otp/request').send({ phone, role }).expect(200);
  const code = sentCodes.last.get(e164(phone))!;
  const res = await request(app).post('/api/v1/auth/otp/verify').send({ phone, role, code }).expect(200);
  return { phone, ...res.body } as { phone: string; accessToken: string; refreshToken: string; isNew: boolean; onboarded: boolean };
}

/** A 16 kHz mono WAV with a tone in it (volume 0 = silence). */
export function wav(seconds = 1, volume = 8000) {
  const samples = Math.round(seconds * 16000), b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) b.writeInt16LE(Math.round(volume * Math.sin(i / 8)), 44 + i * 2);
  return b;
}

/** Owner who has finished onboarding. */
export async function onboardedOwner(name = 'Test Store') {
  const o = await login('owner');
  const auth = { Authorization: `Bearer ${o.accessToken}` };
  await request(app).put('/api/v1/business/language').set(auth).send({ language: 'ur' }).expect(200);
  await request(app).put('/api/v1/business/name').set(auth).send({ name }).expect(200);
  return { ...o, auth };
}
