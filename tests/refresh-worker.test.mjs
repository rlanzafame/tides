import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { triggerWorkflow } from '../proxy/refresh-worker.js';

function fakeFetch(status, text = '') {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return { status, text: async () => text };
  };
  fn.calls = calls;
  return fn;
}

test('refresh worker starts the Pages workflow on main through workflow_dispatch', async () => {
  const f = fakeFetch(204);
  const r = await triggerWorkflow({ GITHUB_REPO: 'octo/tides', GITHUB_TOKEN: 'tok' }, f);
  assert.equal(r.ok, true);
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.equal(url, 'https://api.github.com/repos/octo/tides/actions/workflows/pages.yml/dispatches');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(init.body), { ref: 'main' });
});

test('refresh worker honours WORKFLOW and BRANCH, and reports GitHub errors', async () => {
  const f = fakeFetch(403, '{"message":"Resource not accessible by personal access token"}');
  const r = await triggerWorkflow({ GITHUB_REPO: 'octo/tides', GITHUB_TOKEN: 'tok', WORKFLOW: 'other.yml', BRANCH: 'dev' }, f);
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
  assert.match(r.message, /not accessible/);
  assert.match(f.calls[0].url, /workflows\/other\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(f.calls[0].init.body), { ref: 'dev' });
});

test('refresh worker refuses to call GitHub without its settings', async () => {
  const f = fakeFetch(204);
  assert.equal((await triggerWorkflow({ GITHUB_TOKEN: 'tok' }, f)).ok, false);
  assert.equal((await triggerWorkflow({ GITHUB_REPO: 'octo/tides' }, f)).ok, false);
  assert.equal((await triggerWorkflow({ GITHUB_REPO: 'not a repo', GITHUB_TOKEN: 'tok' }, f)).ok, false);
  assert.equal(f.calls.length, 0);
});

test('refresh worker never triggers from a web request', async () => {
  const res = await worker.fetch(new Request('https://example.workers.dev/'));
  assert.equal(res.status, 200);
  assert.match(await res.text(), /No attempt|Last attempt/);
});
