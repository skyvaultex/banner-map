export async function signalSearchRefresh() {
  const secret = process.env.SEARCH_SIGNAL_SECRET?.trim();
  if (!secret) return;
  try {
    const response = await fetch('https://ptbackend-topaz.vercel.app/api/search-signal', {
      method: 'POST', headers: { Authorization: `Bearer ${secret}` },
      redirect: 'error', signal: AbortSignal.timeout(3000)
    });
    await response.body?.cancel();
    if (!response.ok) console.warn('Search refresh request was not accepted');
  } catch {
    console.warn('Search refresh request failed');
  }
}
