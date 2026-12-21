const batchSize = 100;

export async function signalSearchRefresh(jobIds) {
  const secret = process.env.SEARCH_SIGNAL_SECRET?.trim();
  if (!secret) return;
  if (jobIds === undefined) return postRefresh(secret);
  if (!Array.isArray(jobIds)) return;
  const ids = [...new Set(jobIds.filter(id => Number.isSafeInteger(id) && id > 0))];
  const requests = [];
  for (let i = 0; i < ids.length; i += batchSize) {
    requests.push(postRefresh(secret, ids.slice(i, i + batchSize)));
  }
  await Promise.all(requests);
}

async function postRefresh(secret, jobIds) {
  try {
    const headers = { Authorization: `Bearer ${secret}` };
    if (jobIds) headers['Content-Type'] = 'application/json';
    const response = await fetch('https://ptbackend-topaz.vercel.app/api/search-signal', {
      method: 'POST', headers,
      body: jobIds ? JSON.stringify({ version: 1, jobIds }) : undefined,
      redirect: 'error', signal: AbortSignal.timeout(3000)
    });
    await response.body?.cancel();
    if (!response.ok) console.warn('Search refresh request was not accepted');
  } catch {
    console.warn('Search refresh request failed');
  }
}
