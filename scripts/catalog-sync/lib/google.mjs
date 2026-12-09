/**
 * Minimal Google Drive v3 + Sheets v4 client for the catalog sync (plain fetch, no SDK, Node built-ins only).
 *
 * Authentication (least privilege, no long-lived keys):
 *  - CI: GOOGLE_ACCESS_TOKEN, minted per run by google-github-actions/auth through Workload Identity Federation
 *    (GitHub OIDC → short-lived token of the catalog-sync service account, scopes drive.readonly + spreadsheets).
 *  - Local (developer): GOOGLE_IMPERSONATE_SERVICE_ACCOUNT=<sa email> — your gcloud login mints the same
 *    short-lived service-account token through the IAM Credentials API (needs roles/iam.serviceAccountTokenCreator).
 * The service account can only see files explicitly shared with it (the catalog folder as Viewer, the catalog
 * Sheet as Editor).
 */
import { execFileSync } from 'node:child_process';
import { request, requestJson, SyncError } from './http.mjs';
import { logger } from './log.mjs';

export const SCOPES = ['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/spreadsheets'];
const DRIVE = 'https://www.googleapis.com/drive/v3';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

export const FOLDER_MIME = 'application/vnd.google-apps.folder';
const FILE_FIELDS = 'id,name,mimeType,size,md5Checksum,sha256Checksum,modifiedTime,createdTime,imageMediaMetadata(width,height),parents,trashed';

export async function getAccessToken({ env = process.env, fetchImpl = fetch } = {}) {
  if (env.GOOGLE_ACCESS_TOKEN) return env.GOOGLE_ACCESS_TOKEN;
  const sa = env.GOOGLE_IMPERSONATE_SERVICE_ACCOUNT;
  if (!sa) throw new SyncError('auth', 'No Google credentials: set GOOGLE_ACCESS_TOKEN (CI) or GOOGLE_IMPERSONATE_SERVICE_ACCOUNT (local gcloud impersonation).');
  let userToken;
  try {
    userToken = execFileSync(env.GCLOUD_BIN || 'gcloud', ['auth', 'print-access-token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (e) {
    throw new SyncError('auth', `gcloud could not print an access token (run \`gcloud auth login\`): ${String(e.stderr ?? e.message).slice(0, 200)}`);
  }
  const body = await requestJson(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(sa)}:generateAccessToken`, {
    method: 'POST', label: 'iamcredentials.generateAccessToken', fetchImpl,
    headers: { Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: SCOPES, lifetime: '3600s' }),
  });
  return body.accessToken;
}

export function createGoogleClient({ token, fetchImpl = fetch, retries = 5, timeoutMs = 30_000, sleepImpl } = {}) {
  if (!token) throw new SyncError('auth', 'Google access token missing');
  const auth = { Authorization: `Bearer ${token}` };
  const onRetry = (info) => logger.warn('google.retry', info);
  const common = { fetchImpl, retries, timeoutMs, onRetry, ...(sleepImpl ? { sleepImpl } : {}) };
  const json = (url, opts = {}) => requestJson(url, { ...common, ...opts, headers: { ...auth, ...(opts.headers ?? {}) } });

  return {
    /** Every non-trashed child of a folder (all pages). */
    async listChildren(folderId) {
      const out = [];
      let pageToken;
      let pages = 0;
      do {
        const q = encodeURIComponent(`'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`);
        const url = `${DRIVE}/files?q=${q}&pageSize=1000&orderBy=name&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=${encodeURIComponent(`nextPageToken,files(${FILE_FIELDS})`)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
        const body = await json(url, { label: `drive.files.list(${folderId})` });
        out.push(...(body.files ?? []));
        pageToken = body.nextPageToken;
        if (++pages > 200) throw new SyncError('safety', `drive listing of ${folderId} exceeded 200 pages`);
      } while (pageToken);
      return out;
    },

    async getFile(fileId, fields = FILE_FIELDS) {
      return json(`${DRIVE}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=${encodeURIComponent(fields)}`, { label: `drive.files.get(${fileId})` });
    },

    /** Downloads file bytes, refusing anything larger than maxBytes. */
    async download(fileId, { maxBytes = 25 * 1024 * 1024, timeoutMs: t = 120_000 } = {}) {
      const res = await request(`${DRIVE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
        ...common, timeoutMs: t, label: `drive.files.download(${fileId})`, headers: auth,
      });
      const len = Number(res.headers.get('content-length') ?? 0);
      if (len > maxBytes) throw new SyncError('validation', `file ${fileId} is ${len} bytes (limit ${maxBytes})`);
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) { await reader.cancel(); throw new SyncError('validation', `file ${fileId} exceeds ${maxBytes} bytes`); }
        chunks.push(Buffer.from(value));
      }
      return Buffer.concat(chunks);
    },

    async getSpreadsheet(id, fields = 'spreadsheetId,properties(title,locale,timeZone),sheets(properties,protectedRanges(protectedRangeId,description))') {
      return json(`${SHEETS}/${encodeURIComponent(id)}?fields=${encodeURIComponent(fields)}`, { label: 'sheets.get' });
    },

    /** values.batchGet; UNFORMATTED_VALUE keeps checkboxes as booleans and numbers as numbers. */
    async getValues(id, ranges, { render = 'UNFORMATTED_VALUE' } = {}) {
      const qs = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
      const body = await json(`${SHEETS}/${encodeURIComponent(id)}/values:batchGet?${qs}&valueRenderOption=${render}&dateTimeRenderOption=FORMATTED_STRING&majorDimension=ROWS`, { label: 'sheets.values.batchGet' });
      return (body.valueRanges ?? []).map((v) => v.values ?? []);
    },

    async updateValues(id, data, { input = 'RAW' } = {}) {
      if (!data.length) return null;
      return json(`${SHEETS}/${encodeURIComponent(id)}/values:batchUpdate`, {
        method: 'POST', label: 'sheets.values.batchUpdate', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ valueInputOption: input, data }),
      });
    },

    async clearValues(id, ranges) {
      return json(`${SHEETS}/${encodeURIComponent(id)}/values:batchClear`, {
        method: 'POST', label: 'sheets.values.batchClear', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ranges }),
      });
    },

    async batchUpdate(id, requests) {
      if (!requests.length) return null;
      return json(`${SHEETS}/${encodeURIComponent(id)}:batchUpdate`, {
        method: 'POST', label: 'sheets.batchUpdate', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests }),
      });
    },
  };
}

/**
 * Walks one or more Drive roots breadth-first and returns every folder (with its path) and every file.
 * Any API failure aborts the whole walk: the sync never works from a partial listing.
 */
export async function walkDrive(client, rootIds, { maxFolders = 3000 } = {}) {
  const folders = [];
  const files = [];
  const queue = rootIds.map((id) => ({ id, path: [] }));
  const seen = new Set();
  while (queue.length) {
    const { id, path } = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    if (seen.size > maxFolders) throw new SyncError('safety', `more than ${maxFolders} Drive folders under the catalog roots`);
    const children = await client.listChildren(id);
    for (const c of children) {
      if (c.mimeType === FOLDER_MIME) {
        const p = [...path, c.name];
        folders.push({ id: c.id, name: c.name, path: p, parentId: id, modifiedTime: c.modifiedTime, createdTime: c.createdTime });
        queue.push({ id: c.id, path: p });
      } else {
        files.push({ ...c, folderId: id, path });
      }
    }
  }
  return { folders, files, listedAt: new Date().toISOString(), rootIds };
}
