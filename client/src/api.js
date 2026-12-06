const API = import.meta.env?.VITE_API_URL || '';

// A single deadline covers all attempts, including time spent waiting between retries.
const RETRY_DELAYS_MS = [400, 800, 1600, 3200];
function waitForRetry(delay, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('Request aborted', 'AbortError'));
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, delay);
    function onAbort() { clearTimeout(timer); reject(new DOMException('Request aborted', 'AbortError')); }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function api(path, options={}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  const token = localStorage.getItem('sharespace_token');
  const headers = {...options.headers};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const method = (options.method || 'GET').toUpperCase();
  const retryable = method === 'GET';
  const request = {...options, headers, signal:controller.signal, body: options.body && !(options.body instanceof FormData) && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body};
  let retries = 0;
  try {
    while (true) {
      try {
        const response = await fetch(`${API}/api${path}`, request);
        if (retryable && [502, 503, 504].includes(response.status) && retries < RETRY_DELAYS_MS.length) {
          if (response.body && !response.body.locked) response.body.cancel().catch(() => {});
          await waitForRetry(RETRY_DELAYS_MS[retries++], controller.signal);
          continue;
        }
        const result = await response.json().catch(error => { if (error.name === 'AbortError') throw error; return {}; });
        if (!response.ok) { const error = new Error(result.message || `Request failed (${response.status})`); error.status = response.status; throw error; }
        return result.data;
      } catch (error) {
        if (retryable && error instanceof TypeError && retries < RETRY_DELAYS_MS.length) {
          await waitForRetry(RETRY_DELAYS_MS[retries++], controller.signal);
          continue;
        }
        throw error;
      }
    }
  } catch (error) { if (error.name === 'AbortError') throw new Error('The request timed out. Please try again.'); if (error instanceof TypeError) throw new Error('Could not connect to ShareSpace. Please check your connection.'); throw error; }
  finally { clearTimeout(timeout); }
}
export const imageUrl = path => path ? (/^https?:/.test(path) ? path : `${API}${path.startsWith('/')?'':'/'}${path}`) : '';

// Fetch every page so dashboards and offers include all of a member's listings.
export async function ownedItems(ownerId) {
  const items = [];
  let page = 1;
  let pages;
  do {
    const params = new URLSearchParams({ owner: ownerId, limit: '50', page: String(page) });
    const result = await api('/items?' + params);
    items.push(...result.items);
    pages = result.pages;
    page += 1;
  } while (page <= pages);
  return items;
}
