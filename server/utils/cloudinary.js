// Minimal Cloudinary helpers (no SDK needed).
// Needs CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET on the server for deletes.
// CLOUDINARY_CLOUD_NAME defaults to the cloud the client uploads to.
const crypto = require("crypto");

const CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "da6jhcsmm";
const API_KEY = () => process.env.CLOUDINARY_API_KEY;
const API_SECRET = () => process.env.CLOUDINARY_API_SECRET;

const isCloudinaryConfigured = () => Boolean(API_KEY() && API_SECRET());

let warned = false;
const warnNotConfigured = () => {
  if (warned) return;
  warned = true;
  console.warn("[cloudinary] CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET not set: image cleanup is skipped.");
};

// https://res.cloudinary.com/<cloud>/image/upload/[transforms/]v123/folder/name.jpg -> "folder/name"
// Returns null for anything that is not an image in our own cloud.
const publicIdFromUrl = (url) => {
  if (typeof url !== "string" || url.length > 500) return null;
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com") return null;
  const prefix = `/${CLOUD_NAME}/image/upload/`;
  if (!parsed.pathname.startsWith(prefix)) return null;
  const rest = decodeURIComponent(parsed.pathname.slice(prefix.length));
  const match = rest.match(/(?:^|\/)v\d+\/(.+)\.[a-z0-9]+$/i);
  if (!match) return null;
  const publicId = match[1];
  if (publicId.includes("..")) return null;
  return publicId;
};

const basicAuth = () => "Basic " + Buffer.from(`${API_KEY()}:${API_SECRET()}`).toString("base64");

// Admin API: details of one uploaded image (null if it doesn't exist)
const getImageResource = async (publicId) => {
  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/resources/image/upload/${publicId.split("/").map(encodeURIComponent).join("/")}`,
    { headers: { Authorization: basicAuth() } }
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Cloudinary lookup failed (${res.status})`);
  return res.json();
};

// Upload API: signed destroy
const destroyImage = async (publicId) => {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = crypto
    .createHash("sha1")
    .update(`invalidate=true&public_id=${publicId}&timestamp=${timestamp}${API_SECRET()}`)
    .digest("hex");
  const body = new URLSearchParams({
    public_id: publicId,
    timestamp: String(timestamp),
    invalidate: "true",
    api_key: API_KEY(),
    signature,
  });
  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/destroy`, { method: "POST", body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Cloudinary delete failed (${res.status})`);
  return data.result; // "ok" or "not found"
};

module.exports = { CLOUD_NAME, isCloudinaryConfigured, warnNotConfigured, publicIdFromUrl, getImageResource, destroyImage };
