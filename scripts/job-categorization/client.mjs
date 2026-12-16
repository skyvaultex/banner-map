const base = 'https://api.jobboardly.com/v1';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export const isId = id => Number.isSafeInteger(id) && id > 0;

export class PaginationDrift extends Error {}

export function createClient({ key = process.env.JOBBOARDLY_API_KEY, request = fetch, sleep = wait } = {}) {
  if (!key?.trim()) throw new Error('Missing JOBBOARDLY_API_KEY. Use --public for a public-feed preview only.');
  async function call(path, body) {
    const method = body ? 'PATCH' : 'GET';
    const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await request(base + path, { method, headers, redirect: 'error',
          signal: AbortSignal.timeout(20000), body: body && JSON.stringify(body) });
      } catch {
        throw new Error(`${method} ${path}: network failure; check server state before retrying`);
      }
      if (response.ok) {
        try { return await response.json(); } catch { throw new Error(`${method} ${path}: invalid JSON`); }
      }
      const retry = response.headers.get('Retry-After');
      const delay = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
      // Never replay writes, and never shorten a server-specified cooldown.
      if (body || attempt >= 3 || !(response.status === 429 || response.status >= 500) || delay > 60000) {
        throw new Error(`${method} ${path}: HTTP ${response.status}${retry ? `; Retry-After: ${retry}` : ''}`);
      }
      await sleep(Math.max(1000 * 2 ** attempt, delay || 0));
    }
  }
  function jobPath(id) {
    if (!isId(id)) throw new Error('Invalid job ID');
    return `/jobs/${id}`;
  }
  // The cursor is a scheduling hint, never an ID or timestamp watermark.
  async function scan(cursor) {
    const jobs = new Map();
    let total, pages, next = 3;
    const queue = [1];
    for (const page of queue) {
      const { jobs: rows, meta } = await call(`/jobs?state=published&page=${page}&per=50`);
      if (!Array.isArray(rows) || meta?.current_page !== page || !Number.isSafeInteger(meta.total_pages) ||
          meta.total_pages < 0 || !Number.isSafeInteger(meta.total_count) || meta.total_count < 0 ||
          (total !== undefined && (total !== meta.total_count || pages !== meta.total_pages)) ||
          (!rows.length && meta.total_count)) throw new PaginationDrift('Invalid or changing pagination; retry scan');
      if (page === 1) {
        total = meta.total_count;
        pages = meta.total_pages;
        if (cursor === undefined || pages <= 28) {
          for (let n = 2; n <= pages; n++) queue.push(n);
        } else {
          const start = Number.isSafeInteger(cursor) && cursor >= 3 && cursor <= pages - 2 ? cursor : 3;
          const end = Math.min(start + 23, pages - 2);
          queue.push(2);
          for (let n = start; n <= end; n++) queue.push(n);
          queue.push(pages - 1, pages);
          if (end < pages - 2) next = end - 1; // overlap two pages on the next pass
        }
      }
      if (cursor !== undefined) {
        const expectedPages = Math.ceil(total / 50);
        const expectedSize = Math.min(50, total - (page - 1) * 50);
        if ((pages !== expectedPages && !(total === 0 && pages === 1)) || rows.length !== expectedSize) {
          throw new PaginationDrift('Unexpected page size');
        }
      }
      for (const job of rows) {
        if (!isId(job.id)) throw new Error('Invalid job ID');
        if (jobs.has(job.id)) throw new PaginationDrift('Duplicate job ID');
        jobs.set(job.id, job);
      }
    }
    if (queue.length >= pages && jobs.size !== total) throw new Error('Incomplete job list');
    return { jobs: [...jobs.values()], next, total, pagesRead: queue.length };
  }
  return {
    async categories() {
      const { categories } = await call('/categories');
      if (!Array.isArray(categories)) throw new Error('Missing categories');
      return categories;
    },
    jobs: async () => (await scan()).jobs,
    window: (cursor = 3) => scan(cursor),
    job: id => call(jobPath(id)),
    update(id, ids) {
      if (!ids.length || !ids.every(isId)) throw new Error('Invalid category IDs');
      return call(jobPath(id), { category_ids: [...new Set(ids)] });
    }
  };
}
