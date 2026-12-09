// @vitest-environment node
/** Catalog sheet sync — reliability building blocks: retries, rate limits, timeouts, redaction, lock, Drive walk, images, validation. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { backoff, request, SyncError } from '../../scripts/catalog-sync/lib/http.mjs';
import { redact } from '../../scripts/catalog-sync/lib/log.mjs';
import { createGoogleClient, walkDrive } from '../../scripts/catalog-sync/lib/google.mjs';
import { acquireLock, releaseLock } from '../../scripts/catalog-sync/lib/lock.mjs';
import { collectGarbage, dhash, hamming, renderImage, sniffMime, verifyDownload } from '../../scripts/catalog-sync/lib/images.mjs';
import { validateCatalog } from '../../scripts/catalog-sync/lib/validate.mjs';
import { readCatalog } from '../../scripts/catalog-sync/lib/catalog-io.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const res = (status, body = {}, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
const noSleep = vi.fn(async () => {});
afterEach(() => noSleep.mockClear());

describe('HTTP: retry, backoff, rate limits, timeouts', () => {
  it('retries 5xx and succeeds', async () => {
    const f = vi.fn().mockResolvedValueOnce(res(503)).mockResolvedValueOnce(res(502)).mockResolvedValueOnce(res(200, { ok: 1 }));
    const r = await request('https://x', { fetchImpl: f, sleepImpl: noSleep });
    expect(await r.json()).toEqual({ ok: 1 });
    expect(f).toHaveBeenCalledTimes(3);
  });
  it('honours Retry-After on 429', async () => {
    const f = vi.fn().mockResolvedValueOnce(res(429, {}, { 'retry-after': '7' })).mockResolvedValueOnce(res(200));
    await request('https://x', { fetchImpl: f, sleepImpl: noSleep });
    expect(noSleep).toHaveBeenCalledWith(7000);
  });
  it('treats Google 403 rateLimitExceeded as transient, other 403s as permanent', async () => {
    const rl = vi.fn().mockResolvedValueOnce(res(403, { error: { errors: [{ reason: 'userRateLimitExceeded' }] } })).mockResolvedValueOnce(res(200));
    await request('https://x', { fetchImpl: rl, sleepImpl: noSleep });
    expect(rl).toHaveBeenCalledTimes(2);
    const denied = vi.fn().mockResolvedValue(res(403, { error: { message: 'The caller does not have permission' } }));
    await expect(request('https://x', { fetchImpl: denied, sleepImpl: noSleep })).rejects.toMatchObject({ code: 'forbidden' });
    expect(denied).toHaveBeenCalledTimes(1);
  });
  it('never retries 401 (expired/invalid credentials)', async () => {
    const f = vi.fn().mockResolvedValue(res(401));
    await expect(request('https://x', { fetchImpl: f, sleepImpl: noSleep })).rejects.toMatchObject({ code: 'auth' });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('gives up after the retry budget with the last error', async () => {
    const f = vi.fn().mockResolvedValue(res(500));
    await expect(request('https://x', { fetchImpl: f, sleepImpl: noSleep, retries: 2 })).rejects.toBeInstanceOf(SyncError);
    expect(f).toHaveBeenCalledTimes(3);
  });
  it('times out hung requests and retries them', async () => {
    let calls = 0;
    const f = (url, init) => (++calls < 2 ? new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('t'), { name: 'TimeoutError' })))) : Promise.resolve(res(200)));
    await request('https://x', { fetchImpl: f, sleepImpl: noSleep, timeoutMs: 20 });
    expect(calls).toBe(2);
    const hang = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('t'), { name: 'TimeoutError' }))));
    await expect(request('https://x', { fetchImpl: hang, sleepImpl: noSleep, timeoutMs: 10, retries: 1 })).rejects.toMatchObject({ code: 'timeout' });
  });
  it('backoff is jittered, exponential and capped', () => {
    for (let a = 0; a < 12; a++) {
      const d = backoff(a, 500);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(32_000);
    }
  });
});

describe('logs never contain credentials', () => {
  it('masks Google tokens, bearer/basic headers, private keys and env secrets', () => {
    process.env.CLOUDFLARE_API_TOKEN = 'cf-secret-token-value-123';
    const s = redact({ a: 'ya29.a0AfB_byC-xyz', h: 'Authorization: Bearer abc.def-ghi', b: 'Basic YWxuYXNyOnNlY3JldA==', k: '"private_key": "-----BEGIN PRIVATE KEY-----\\nMII\\n-----END PRIVATE KEY-----"', c: 'token cf-secret-token-value-123 leaked' });
    expect(s).not.toMatch(/ya29\.a0|abc\.def|YWxuYXNy|MII|cf-secret-token-value-123/);
    delete process.env.CLOUDFLARE_API_TOKEN;
  });
});

describe('Drive walk', () => {
  it('follows pagination and builds folder paths', async () => {
    const pages = {
      root: [{ files: [{ id: 'a', name: 'Bedrooms', mimeType: 'application/vnd.google-apps.folder' }], nextPageToken: 'p2' }, { files: [{ id: 'f0', name: 'readme.txt', mimeType: 'text/plain' }] }],
      a: [{ files: [{ id: 'b', name: 'BR-20 x', mimeType: 'application/vnd.google-apps.folder' }] }],
      b: [{ files: [{ id: 'f1', name: '01.jpg', mimeType: 'image/jpeg' }] }],
    };
    const fetchImpl = async (url) => {
      const u = new URL(url);
      const parent = /'([^']+)' in parents/.exec(u.searchParams.get('q'))[1];
      const page = u.searchParams.get('pageToken') ? 1 : 0;
      return res(200, pages[parent][page]);
    };
    const client = createGoogleClient({ token: 't', fetchImpl, sleepImpl: noSleep });
    const w = await walkDrive(client, ['root']);
    expect(w.folders.map((f) => f.path.join('/'))).toEqual(['Bedrooms', 'Bedrooms/BR-20 x']);
    expect(w.files.map((f) => `${f.folderId}:${f.name}`)).toEqual(['root:readme.txt', 'b:01.jpg']);
  });
  it('any listing failure aborts the walk (never works from a partial Drive listing)', async () => {
    const fetchImpl = async (url) => {
      const parent = /'([^']+)' in parents/.exec(new URL(url).searchParams.get('q'))[1];
      return parent === 'a' ? res(404, { error: { message: 'File not found' } }) : res(200, { files: [{ id: 'a', name: 'A', mimeType: 'application/vnd.google-apps.folder' }] });
    };
    const client = createGoogleClient({ token: 't', fetchImpl, sleepImpl: noSleep });
    await expect(walkDrive(client, ['root'])).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('run lock (sheet lease)', () => {
  const fakeSheet = () => {
    const cells = { A1: 'lock_holder', B1: '', A2: 'lock_expires', B2: '' };
    return {
      cells,
      getValues: async () => [[[cells.A1, cells.B1], [cells.A2, cells.B2]]],
      updateValues: async (_id, data) => { const [[, h], [, e]] = data[0].values; cells.B1 = h; cells.B2 = e; },
    };
  };
  const opts = { now: () => Date.parse('2026-12-09T12:00:00Z'), sleep: async () => {} };
  it('acquires a free lock, refuses a held one, takes over an expired one, releases only its own', async () => {
    const s = fakeSheet();
    await acquireLock(s, 'id', 'run-1', opts);
    expect(s.cells.B1).toBe('run-1');
    await expect(acquireLock(s, 'id', 'run-2', opts)).rejects.toMatchObject({ code: 'locked' });
    expect(await releaseLock(s, 'id', 'run-2')).toBe(false);
    await acquireLock(s, 'id', 'run-2', { ...opts, now: () => Date.parse('2026-12-09T13:00:00Z') });
    expect(s.cells.B1).toBe('run-2');
    expect(await releaseLock(s, 'id', 'run-2')).toBe(true);
    expect(s.cells.B1).toBe('');
  });
});

describe('image pipeline', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-sync-'));
  const job = (over = {}) => ({ productId: 'pv-br-90', code: 'BR-90', dir: 'images/catalog/bedrooms/test', ...over });

  it('renders 640/1400 WebP renditions without upscaling and strips metadata', async () => {
    const buf = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#8a6a4a' } }).jpeg().withMetadata({ exif: { IFD0: { Copyright: 'x' } } }).toBuffer();
    const { sha256, rendition } = await renderImage({ sharp, buf, job: job(), root: tmp });
    expect(sha256).toBe(crypto.createHash('sha256').update(buf).digest('hex'));
    expect(rendition.full).toBe(`/images/catalog/bedrooms/test/${sha256.slice(0, 12)}-1400.webp`);
    const full = await sharp(path.join(tmp, 'public', rendition.full)).metadata();
    const card = await sharp(path.join(tmp, 'public', rendition.card)).metadata();
    expect(full.format).toBe('webp');
    expect(full.width).toBe(900); // never upscaled to 1400
    expect(card.width).toBe(640);
    expect(full.exif).toBeUndefined();
    expect(rendition).toMatchObject({ width: 900, height: 600, originalWidth: 900, originalHeight: 600 });
  });
  it('applies EXIF orientation (portrait photos stay portrait)', async () => {
    const buf = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#222' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const { rendition } = await renderImage({ sharp, buf, job: job(), root: tmp });
    expect(rendition.height).toBeGreaterThan(rendition.width);
  });
  it('rejects corrupt, non-image and tiny files with Arabic messages', async () => {
    const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#fff' } }).png().toBuffer();
    await expect(renderImage({ sharp, buf: png.subarray(0, 200), job: job(), root: tmp })).rejects.toMatchObject({ code: 'validation' });
    await expect(renderImage({ sharp, buf: Buffer.from('%PDF-1.7 hello'), job: job(), root: tmp })).rejects.toMatchObject({ code: 'validation', message: expect.stringMatching(/مش صورة/) });
    const tiny = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#fff' } }).jpeg().toBuffer();
    await expect(renderImage({ sharp, buf: tiny, job: job(), root: tmp })).rejects.toMatchObject({ message: expect.stringMatching(/صغيرة/) });
  });
  it('detects truncated / altered downloads by size and checksum', () => {
    const b = Buffer.from('hello world');
    const md5 = crypto.createHash('md5').update(b).digest('hex');
    expect(() => verifyDownload(b, { size: 11, md5 })).not.toThrow();
    expect(() => verifyDownload(b.subarray(0, 5), { size: 11, md5 })).toThrow(/ناقص/);
    expect(() => verifyDownload(b, { size: 11, md5: 'x'.repeat(32) })).toThrow(/MD5/);
  });
  it('sniffs real file types from bytes, not names', () => {
    expect(sniffMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffMime(Buffer.from('RIFF0000WEBPVP8 '))).toBe('image/webp');
    expect(sniffMime(Buffer.from('GIF89a......'))).toBeNull();
  });
  it('perceptual hash: same picture re-encoded is near, different picture is far', async () => {
    const base = sharp({ create: { width: 800, height: 600, channels: 3, background: '#fff' } }).composite([{ input: { create: { width: 400, height: 600, channels: 3, background: '#000' } }, left: 0, top: 0 }]);
    const a = await base.clone().jpeg({ quality: 95 }).toBuffer();
    const b = await base.clone().jpeg({ quality: 40 }).toBuffer();
    const c = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#fff' } }).composite([{ input: { create: { width: 800, height: 300, channels: 3, background: '#000' } }, left: 0, top: 0 }]).jpeg().toBuffer();
    expect(hamming(await dhash(sharp, a), await dhash(sharp, b))).toBeLessThanOrEqual(4);
    expect(hamming(await dhash(sharp, a), await dhash(sharp, c))).toBeGreaterThan(10);
  });
  it('garbage collection removes only unreferenced sync renditions, never legacy files', () => {
    const gcRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-sync-gc-'));
    const dir = path.join(gcRoot, 'public/images/catalog/bedrooms/gc');
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ['aaaaaaaaaaaa-640.webp', 'bbbbbbbbbbbb-640.webp', 'legacy-photo-640.webp']) fs.writeFileSync(path.join(dir, f), 'x');
    const catalog = { legacy: [], expansion: [{ gallery: { en: [{ card: '/images/catalog/bedrooms/gc/aaaaaaaaaaaa-640.webp', full: '/none' }], ar: [] } }] };
    const removed = collectGarbage(gcRoot, catalog, { renditions: {} });
    expect(removed).toEqual(['/images/catalog/bedrooms/gc/bbbbbbbbbbbb-640.webp']);
    expect(fs.existsSync(path.join(dir, 'legacy-photo-640.webp'))).toBe(true);
  });
});

describe('catalog validation gate', () => {
  it('accepts the current catalog', () => {
    const c = readCatalog(root);
    const v = validateCatalog(root, c);
    expect(v.errors).toEqual([]);
    expect(v.counts.active).toBe([...c.legacy, ...c.expansion].filter((p) => (p.status ?? 'active') === 'active').length);
    expect(v.counts.active).toBeGreaterThan(0);
  });
  it('rejects missing image files, unknown categories, duplicate routes and lost launch URLs', () => {
    const c = readCatalog(root);
    c.legacy[0].gallery.en[0] = { ...c.legacy[0].gallery.en[0], full: '/images/catalog/nope/missing-1400.webp' };
    c.legacy[1].categoryId = 'garden';
    c.expansion[0].slug = c.expansion[1].slug; c.expansion[0].categoryId = c.expansion[1].categoryId;
    c.expansion.splice(5, 1);
    const v = validateCatalog(root, c);
    const all = v.errors.join('\n');
    expect(all).toMatch(/missing file/);
    expect(all).toMatch(/unknown category garden/);
    expect(all).toMatch(/duplicate route/);
    expect(all).toMatch(/no longer exists/);
  });
  it('a product hidden by the owner in the sheet is a warning, not an error', () => {
    const c = readCatalog(root);
    Object.assign(c.legacy[0], { status: 'draft', sync: { by: 'catalog-sheet', updatedAt: 'x', fields: ['status'] } });
    const v = validateCatalog(root, c);
    expect(v.errors).toEqual([]);
    expect(v.warnings.join()).toMatch(/hid/);
  });
});
