// fetch() with a timeout and a status-box entry.

import { startTask } from '../status.js';

export class FetchError extends Error {
  constructor(message, { status = 0, kind = 'http' } = {}) {
    super(message);
    this.status = status;
    this.kind = kind; // 'http' | 'network' | 'timeout' | 'format'
  }
}

/**
 * Fetch a URL as text.
 * @param {string} url
 * @param {{label?: string, timeoutMs?: number, quiet?: boolean, task?: object}} opts
 *   label: status-box label (no status entry when quiet or a task is supplied)
 */
export async function fetchText(url, { label = url, timeoutMs = 30000, quiet = false, task = null } = {}) {
  const own = !task && !quiet ? startTask(label) : null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    let res;
    try {
      res = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    } catch (e) {
      if (e && e.name === 'AbortError') throw new FetchError(`timed out after ${Math.round(timeoutMs / 1000)} s`, { kind: 'timeout' });
      throw new FetchError('network error or blocked by the browser (CORS)', { kind: 'network' });
    }
    if (!res.ok) throw new FetchError(`HTTP ${res.status}`, { status: res.status });
    const text = await res.text();
    if (own) own.done(`${Math.max(1, Math.round(text.length / 1024))} KB`);
    return text;
  } catch (e) {
    if (own) own.fail(e.message);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson(url, opts) {
  const text = await fetchText(url, opts);
  try {
    return JSON.parse(text);
  } catch {
    throw new FetchError('response was not JSON', { kind: 'format' });
  }
}
