/**
 * Run lock with a lease, stored in the hidden `_system` tab of the catalog sheet. Protects against two sync runs
 * (CI + a developer's local run, or two manual dispatches) writing the same sheet/catalog at once. GitHub's
 * `concurrency` group serialises CI runs; this lock also covers runs outside CI. A crashed run's lock expires.
 */
import { SyncError } from './http.mjs';
import { SHEET, q } from './sheet-schema.mjs';

const RANGE = `${q(SHEET.system)}!A1:B2`;

export async function acquireLock(client, sheetId, runId, { leaseMinutes = 50, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const [[[, holder] = [], [, expires] = []] = []] = await client.getValues(sheetId, [RANGE]);
  if (holder && holder !== runId && Date.parse(expires) > now()) {
    throw new SyncError('locked', `another sync run holds the lock (${holder}) until ${expires}`);
  }
  const until = new Date(now() + leaseMinutes * 60_000).toISOString();
  await client.updateValues(sheetId, [{ range: RANGE, values: [['lock_holder', runId], ['lock_expires', until]] }]);
  await sleep(1500);
  const [[[, check] = []] = []] = await client.getValues(sheetId, [RANGE]);
  if (check !== runId) throw new SyncError('locked', `lost the lock race to ${check}`);
  return until;
}

export async function releaseLock(client, sheetId, runId) {
  const [[[, holder] = []] = []] = await client.getValues(sheetId, [RANGE]);
  if (holder && holder !== runId) return false;
  await client.updateValues(sheetId, [{ range: RANGE, values: [['lock_holder', ''], ['lock_expires', '']] }]);
  return true;
}
