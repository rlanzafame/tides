// Optional: a dependable 30-minute refresh of the GitHub Pages site.
//
// GitHub runs the workflow's own schedule on a best-effort basis: scheduled runs are often
// late or skipped, sometimes for hours, so the CDEC snapshot on the site goes stale. This
// Cloudflare Worker has its own timer (a Cron Trigger) and starts the workflow through
// GitHub's API instead ("Run workflow", the workflow_dispatch event), which GitHub does not skip.
//
// Setup (about 10 minutes; README → "Dependable refresh"):
// 1. GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens →
//    Generate new token. Repository access: only this repository. Permissions →
//    Repository permissions → Actions: Read and write. Copy the token.
// 2. Cloudflare dashboard → Workers & Pages → Create → "Hello World" Worker → Edit code →
//    paste this file → Deploy.
// 3. The Worker's Settings → Variables and Secrets:
//      GITHUB_REPO   (text)   owner/repository, e.g. octocat/tides
//      GITHUB_TOKEN  (secret) the token from step 1
//    Optional: WORKFLOW (text, default pages.yml) and BRANCH (text, default main).
// 4. The Worker's Settings → Trigger events → Add → Cron Triggers → */30 * * * * → Add.
//
// Opening the Worker's URL shows when it last started the workflow; it never starts one
// from a web request, so the URL can't be used to trigger builds.

const API = 'https://api.github.com';

/** Start the workflow once. Returns { ok, status, message }. */
export async function triggerWorkflow(env, fetchImpl = fetch) {
  const repo = env.GITHUB_REPO;
  const token = env.GITHUB_TOKEN;
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return { ok: false, status: 0, message: 'GITHUB_REPO is not set (owner/repository)' };
  if (!token) return { ok: false, status: 0, message: 'GITHUB_TOKEN is not set' };
  const workflow = env.WORKFLOW || 'pages.yml';
  const ref = env.BRANCH || 'main';
  const res = await fetchImpl(`${API}/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'tide-cycle-explorer-refresh',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref }),
  });
  if (res.status === 204) return { ok: true, status: 204, message: `started ${workflow} on ${ref}` };
  const text = await res.text().catch(() => '');
  return { ok: false, status: res.status, message: `GitHub answered ${res.status}: ${text.slice(0, 300)}` };
}

let last = null; // kept while this Worker instance lives; for the status page only

export default {
  async scheduled(event, env, ctx) {
    const result = await triggerWorkflow(env);
    last = { time: new Date().toISOString(), ...result };
    // A failed run shows in the Worker's logs (Workers & Pages → the Worker → Logs).
    if (!result.ok) throw new Error(result.message);
  },

  async fetch() {
    const body = last
      ? `Last attempt ${last.time}: ${last.ok ? 'OK' : 'failed'} (${last.message})`
      : 'No attempt recorded by this instance yet. Check the Worker logs, or the Actions tab on GitHub for "workflow_dispatch" runs.';
    return new Response(body + '\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  },
};
