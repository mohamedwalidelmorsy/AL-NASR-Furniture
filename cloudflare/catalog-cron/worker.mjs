// Catalog sync trigger: a Cloudflare Cron Trigger that starts the existing GitHub Actions workflow every 15 minutes.
//
// Why this exists: GitHub's own `schedule` event never fired for this repository (0 schedule events since the
// workflow reached main on 2026-12-09, also for a */5 probe workflow), the same symptom other public repositories
// reported that week. workflow_dispatch works, so this Worker calls it. The sync engine itself is unchanged and
// still runs on GitHub Actions; this Worker only says "run now".
//
// Security: no fetch route (workers_dev and preview URLs are off), fixed repository/workflow/inputs, and a
// fine-grained GitHub token (secret GITHUB_DISPATCH_TOKEN) limited to this one repository with Actions: write only.
// The token never appears in logs.

const REPO = 'mohamedwalidelmorsy/AL-NASR-Furniture';
const WORKFLOW = 'catalog-sync.yml';
const BODY = { ref: 'main', inputs: { target: 'production', mode: 'sync', source: 'cloudflare-cron' } };
const API = `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}`;

function headers(token) {
  return {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'al-nasr-catalog-cron',
    'content-type': 'application/json',
  };
}

async function dispatch(token) {
  const res = await fetch(`${API}/dispatches`, { method: 'POST', headers: headers(token), body: JSON.stringify(BODY) });
  const text = await res.text();
  let runId = null;
  try { runId = JSON.parse(text).workflow_run_id ?? null; } catch { /* 204 has no body */ }
  return { ok: res.ok, status: res.status, runId, detail: res.ok ? '' : text.slice(0, 300) };
}

const worker = {
  async scheduled(controller, env) {
    const log = (level, event, extra = {}) =>
      console[level](JSON.stringify({ event, cron: controller.cron, scheduledTime: new Date(controller.scheduledTime).toISOString(), ...extra }));
    if (!env.GITHUB_DISPATCH_TOKEN) { log('warn', 'skipped.no_token'); return; }

    let r = await dispatch(env.GITHUB_DISPATCH_TOKEN);
    // GitHub disables workflows with a schedule after 60 days without repository activity; a disabled workflow
    // also refuses dispatches. Re-enable it (Actions: write covers this) and try once more.
    if (!r.ok && /disabled/i.test(r.detail)) {
      const en = await fetch(`${API}/enable`, { method: 'PUT', headers: headers(env.GITHUB_DISPATCH_TOKEN) });
      log('warn', 'workflow.reenabled', { status: en.status });
      r = await dispatch(env.GITHUB_DISPATCH_TOKEN);
    }
    if (!r.ok) {
      log('error', 'dispatch.failed', { status: r.status, detail: r.detail });
      throw new Error(`GitHub dispatch failed with HTTP ${r.status}`); // marks the invocation as failed in Cloudflare
    }
    log('log', 'dispatch.ok', { status: r.status, runId: r.runId });
  },

  async fetch() {
    return new Response('Not found', { status: 404 });
  },
};

export default worker;
