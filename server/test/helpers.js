const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function waitForHealth(baseUrl, { requireRover = false, timeoutMs = 10000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) {
        if (!requireRover) return;
        const data = await res.json();
        if (data.roverLinkState === 'connected') return;
      }
    } catch {}
    await wait(100);
  }
  throw new Error(`Timed out waiting for ${baseUrl}/health`);
}
