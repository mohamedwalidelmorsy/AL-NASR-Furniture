/**
 * Image stage (needs `sharp`, loaded only when there is something to render).
 * Same renditions as the approved pipeline (scripts/build-catalog-update.mjs): WebP q82 at 640 px (cards) and
 * 1400 px (detail/lightbox), never upscaled; plus EXIF auto-orientation and metadata stripping (no GPS/EXIF
 * leaks). Originals are only read, never modified or published.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SyncError } from './http.mjs';
import { IMAGE_MIME, MAX_IMAGE_BYTES, MIN_IMAGE_SIDE } from './model.mjs';

export const PIPELINE = 'webp-q82-640-1400-autorotate-v1';

export function sniffMime(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');

/** Checks a downloaded original against Drive's metadata (detects truncated/interrupted downloads). */
export function verifyDownload(buf, job) {
  if (job.size && buf.length !== job.size) throw new SyncError('integrity', `التحميل ناقص (${buf.length} من ${job.size} بايت)`);
  if (job.md5 && md5(buf) !== job.md5) throw new SyncError('integrity', 'بصمة MD5 مش مطابقة لـ Drive (التحميل اتقطع أو الملف اتغير أثناء التحميل)');
  const sha = sha256(buf);
  if (job.sha256 && sha !== job.sha256) throw new SyncError('integrity', 'بصمة SHA-256 مش مطابقة لـ Drive');
  return sha;
}

/** 64-bit difference hash (for "visually similar" review flags). */
export async function dhash(sharp, buf) {
  const px = await sharp(buf).rotate().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? '1' : '0';
  return BigInt('0b' + bits).toString(16).padStart(16, '0');
}

export function hamming(a, b) {
  let x = BigInt('0x' + a) ^ BigInt('0x' + b);
  let n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

/**
 * Validates and renders one original. Throws SyncError('validation'|'integrity') with an Arabic, owner-readable
 * message when the file is not a usable image.
 */
export async function renderImage({ sharp, buf, job, root }) {
  if (buf.length > MAX_IMAGE_BYTES) throw new SyncError('validation', 'الصورة أكبر من 25 ميجا');
  const mime = sniffMime(buf);
  if (!mime || !IMAGE_MIME.has(mime)) throw new SyncError('validation', 'الملف مش صورة JPG/PNG/WebP سليمة');
  let meta;
  try {
    meta = await sharp(buf, { failOn: 'error', limitInputPixels: 120_000_000 }).metadata();
  } catch (e) {
    throw new SyncError('validation', 'الصورة بايظة ومش بتتفتح — ارفعها تاني أو صدّرها JPG من جديد', { decoder: String(e.message).slice(0, 120) });
  }
  const o = meta.autoOrient ?? { width: meta.width, height: meta.height };
  if (!o.width || !o.height) throw new SyncError('validation', 'الصورة بايظة (مالهاش أبعاد)');
  if (Math.max(o.width, o.height) < MIN_IMAGE_SIDE) throw new SyncError('validation', `الصورة صغيرة جداً (${o.width}×${o.height})`);
  const sha = sha256(buf);
  const base = `${job.dir}/${sha.slice(0, 12)}`;
  const make = async (w, suffix) => {
    const rel = `${base}-${suffix}.webp`;
    const abs = path.join(root, 'public', rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.tmp-${process.pid}`;
    let info;
    try {
      info = await sharp(buf, { failOn: 'error', limitInputPixels: 120_000_000 }).rotate().resize({ width: Math.min(w, o.width), withoutEnlargement: true }).webp({ quality: 82 }).toFile(tmp);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      throw new SyncError('validation', `فشل تجهيز الصورة (${String(e.message).slice(0, 80)})`);
    }
    fs.renameSync(tmp, abs);
    return { path: '/' + rel, width: info.width, height: info.height, bytes: info.size };
  };
  const card = await make(640, '640');
  const full = await make(1400, '1400');
  return {
    sha256: sha,
    rendition: {
      card: card.path, full: full.path, width: full.width, height: full.height,
      originalWidth: o.width, originalHeight: o.height, bytes: card.bytes + full.bytes,
      md5: md5(buf), dhash: await dhash(sharp, buf), pipeline: PIPELINE,
    },
  };
}

/**
 * Deletes sync-generated renditions (<sha12>-640/1400.webp) that neither a catalog record nor the rendition
 * manifest references any more. Legacy files (other naming) are never touched.
 */
export function collectGarbage(root, catalog, manifest = { renditions: {} }) {
  const referenced = new Set();
  for (const p of [...catalog.legacy, ...catalog.expansion]) for (const l of ['en', 'ar']) for (const im of p.gallery[l] ?? []) { referenced.add(im.card); referenced.add(im.full); }
  for (const r of Object.values(manifest.renditions)) { referenced.add(r.card); referenced.add(r.full); }
  const dirRoot = path.join(root, 'public/images/catalog');
  const removed = [];
  if (!fs.existsSync(dirRoot)) return removed;
  for (const ent of fs.readdirSync(dirRoot, { recursive: true, withFileTypes: true })) {
    if (!ent.isFile() || !/^[0-9a-f]{12}-(640|1400)\.webp$/.test(ent.name)) continue;
    const abs = path.join(ent.parentPath ?? ent.path, ent.name);
    const rel = '/' + path.relative(path.join(root, 'public'), abs).split(path.sep).join('/');
    if (!referenced.has(rel)) { fs.rmSync(abs); removed.push(rel); }
  }
  return removed;
}
