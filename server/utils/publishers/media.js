// Prepares post image links before they go to LinkedIn or Facebook.
// Phone photos can be HEIC/WebP/AVIF, which LinkedIn and Facebook don't take, and very
// large files can be refused. For our Cloudinary images we ask Cloudinary for a copy that
// is at most 2048 px on its longest side, JPG unless it is already JPG/PNG/GIF.
const KEEP_FORMATS = new Set(["jpg", "jpeg", "png", "gif"]);

const socialImageUrl = (url) => {
  if (typeof url !== "string") return url;
  let parsed;
  try { parsed = new URL(url); } catch { return url; }
  if (parsed.hostname !== "res.cloudinary.com") return url;
  const marker = "/image/upload/";
  const at = parsed.pathname.indexOf(marker);
  if (at === -1) return url;
  const rest = parsed.pathname.slice(at + marker.length);
  const ext = (rest.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  if (ext === "gif") return url; // keep animated GIFs as they are
  const steps = ["c_limit,w_2048,h_2048", "q_auto:good"];
  if (!ext || !KEEP_FORMATS.has(ext)) steps.push("f_jpg");
  parsed.pathname = parsed.pathname.slice(0, at + marker.length) + steps.join(",") + "/" + rest;
  return parsed.toString();
};

module.exports = { socialImageUrl };
