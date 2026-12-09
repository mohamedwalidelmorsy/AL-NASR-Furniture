/**
 * Read-only Cloudflare API helpers for the deploy guard: which version (and git tag) is live on a Worker.
 */
import { requestJson, SyncError } from './http.mjs';

export async function liveVersion({ accountId, script, token, fetchImpl = fetch }) {
  if (!accountId || !token) throw new SyncError('auth', 'CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required');
  const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${script}`;
  const headers = { Authorization: `Bearer ${token}` };
  const deps = await requestJson(`${base}/deployments`, { headers, label: 'cf.deployments', fetchImpl });
  const list = deps.result?.deployments ?? [];
  const latest = [...list].sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on))[0];
  if (!latest) throw new SyncError('not_found', `no deployments for ${script}`);
  const full = latest.versions?.find((v) => v.percentage === 100) ?? latest.versions?.[0];
  const ver = await requestJson(`${base}/versions/${full.version_id}`, { headers, label: 'cf.version', fetchImpl });
  const ann = ver.result?.annotations ?? ver.result?.metadata?.annotations ?? {};
  return { versionId: full.version_id, deploymentId: latest.id, createdOn: latest.created_on, tag: ann['workers/tag'] ?? null, message: ann['workers/message'] ?? null };
}
