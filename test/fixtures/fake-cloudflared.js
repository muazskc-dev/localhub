// Test stand-in for cloudflared: prints what the real one prints when a tunnel is up, then waits.
// FAKE_CF_MODE: quick (default), domain (needs TUNNEL_TOKEN), die (exits at once).
const mode = process.env.FAKE_CF_MODE || 'quick';
if (mode === 'die') {
  console.error('ERR failed to connect to the edge');
  process.exit(1);
}
if (mode === 'domain' && !process.env.TUNNEL_TOKEN) {
  console.error('ERR no token');
  process.exit(2);
}
setTimeout(() => {
  if (mode === 'quick') console.error('INF |  https://fake-share-words.trycloudflare.com  |');
  else console.error('INF Registered tunnel connection connIndex=0');
}, 100);
setInterval(() => {}, 1000);
