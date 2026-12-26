// The owner's own photos of items. The real file type is read from the first bytes; the browser's name and type
// are not trusted. A photo is stored as <business>/<random name>, and anyone who knows that name can see it: an
// <img> cannot send a login, and a picture of soap is not private. Nothing else is ever stored here.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { config } from '../../config';
import { getContext } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { PICTURES } from './commonItems';

export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
const NAME = /^[0-9a-f]{24}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

/** jpg, png or webp by the real contents, or null. */
export function photoType(b: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}
/** A ready-made picture, or a photo this business uploaded. */
export const isOwnPicture = (image: string) => (PICTURES as readonly string[]).includes(image) || (NAME.test(image) && image.startsWith(`${getContext()!.tenantId}/`));

const read = multer({ storage: multer.memoryStorage(), limits: { fileSize: PHOTO_MAX_BYTES, files: 1, fields: 0 } }).single('photo');
export const photoUploadRouter = Router();
photoUploadRouter.post('/photo', (req, res, next) => {
  const tenantId = getContext()!.tenantId!;   // read before the upload stream, which can lose the request context
  read(req, res, async (err: unknown) => {
    try {
      if (err) throw (err as { code?: string }).code === 'LIMIT_FILE_SIZE' ? new AppError(413, 'PHOTO_TOO_LARGE', 'The photo must be 2 MB or less') : Errors.badRequest('Send one photo');
      const type = req.file && photoType(req.file.buffer);
      if (!type) throw new AppError(415, 'PHOTO_TYPE', 'The photo must be JPG, PNG or WebP');
      const image = `${tenantId}/${crypto.randomUUID()}.${type}`;
      await fs.mkdir(path.join(config.PHOTO_DIR, tenantId), { recursive: true });
      await fs.writeFile(path.join(config.PHOTO_DIR, image), req.file!.buffer);
      res.status(201).json({ image });
    } catch (e) { next(e); }
  });
});

/** Shown by <img> on the web app, which is another origin, so it says that this is allowed. */
export const photoRouter = Router();
photoRouter.get('/:shop/:file', async (req, res) => {
  const name = `${req.params.shop}/${req.params.file}`;
  const file = NAME.test(name) ? await fs.readFile(path.join(config.PHOTO_DIR, name)).catch(() => null) : null;
  if (!file) throw Errors.notFound('Photo');
  res.set({ 'Cache-Control': 'public, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'cross-origin' }).type(path.extname(name)).send(file);
});
