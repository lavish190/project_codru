// The visitor's real IP address (RC2).
// The first X-Forwarded-For value is whatever the browser sent, so it can be faked.
// Express's "trust proxy" setting (app.js) reads the header from the right, skipping only
// the proxies we trust, so req.ip is the address our own proxy actually saw.
// TRUST_PROXY_HOPS = how many proxies sit in front of the API (default 1, e.g. the
// host's load balancer). Set it to 2 if Cloudflare's proxy is also in front.
const clientIp = (req) => req.ip || req.socket?.remoteAddress || "unknown";

const trustProxySetting = () => {
  const hops = Number(process.env.TRUST_PROXY_HOPS);
  return Number.isInteger(hops) && hops >= 0 ? hops : 1;
};

module.exports = { clientIp, trustProxySetting };
