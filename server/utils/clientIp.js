// The visitor's real IP address (RC2).
// The API runs in Docker on a Hetzner server behind Cloudflare's proxy. Browsers can
// put anything in X-Forwarded-For, so we only believe that header when the request
// really came from one of our own hops: Cloudflare's published IP ranges, or a local /
// private address (Docker's bridge, a reverse proxy on the same machine).
// Express's "trust proxy" then walks X-Forwarded-For from the right and stops at the
// first address that isn't one of those, which is the real visitor. A request that
// skips Cloudflare and hits the server directly gets its own socket address, so it
// can't fake an IP either.
//
// Cloudflare's ranges: https://www.cloudflare.com/ips/ (last changed Sep 2023).
// TRUST_PROXY (optional env) replaces this list, e.g. "1" or "loopback, 10.0.0.0/8".

const CLOUDFLARE_RANGES = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
  "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
  "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32",
  "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
];

const trustProxySetting = () => {
  const custom = String(process.env.TRUST_PROXY || "").trim();
  if (custom) return /^\d+$/.test(custom) ? Number(custom) : custom.split(",").map((s) => s.trim()).filter(Boolean);
  return ["loopback", "linklocal", "uniquelocal", ...CLOUDFLARE_RANGES];
};

const clientIp = (req) => req.ip || req.socket?.remoteAddress || "unknown";

module.exports = { clientIp, trustProxySetting, CLOUDFLARE_RANGES };
