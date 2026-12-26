// ==========================================
// LINK PREVIEWS FOR APP LINKS (WhatsApp, Telegram, Facebook, LinkedIn, X, Slack...)
// The app is a single page: every link gets the same index.html, and link preview bots
// don't run JavaScript. vercel.json sends ONLY those bots here (by user agent) for the
// pages people share; people still get the normal app straight from the CDN.
// This returns the app's own index.html with that page's title, text and picture.
// The brochure link (/plan-details/:id) is never looked up, so a preview is not counted
// as a brochure view.
// ==========================================

const APP_URL = "https://app.curiousteamlearning.com";
const SHARE_IMAGE = `${APP_URL}/share/cute-learning.jpg`;
const API = (process.env.VITE_API || "https://api.curiousteamlearning.com/").replace(/\/?$/, "/");

const DEFAULT_META = {
  title: "CuTe Learning App",
  description: "Classes, progress reports and parent-teacher messages for CuTe Learning families. 1:1 online homeschooling for ages 4–19.",
  image: SHARE_IMAGE,
  type: "website",
};

// Pages with fixed text (no lookup needed)
const STATIC_PAGES = [
  [/^\/+homeschool-application\/?$/i, {
    title: "Book a free discovery call | CuTe Learning",
    description: "Pick a time for a free call about 1:1 online homeschooling for your child. We listen first, then suggest a plan.",
  }],
  [/^\/plan-details\/[^/]+\/?$/i, {
    title: "Your CuTe Learning homeschooling plan",
    description: "How 1:1 online homeschooling works: daily classes, subjects, certificates and fees. Book a free call from inside the plan.",
  }],
  [/^\/work-with-us\/?$/i, {
    title: "Work with us | CuTe Learning",
    description: "Internships and teaching roles at CuTe Learning. Help children learn 1:1, at their own pace.",
  }],
  [/^\/signup\/?$/i, {
    title: "Join CuTe Learning",
    description: "Create your free account for classes, progress reports and messages with your child's teacher.",
  }],
  [/^\/signin\/?$/i, { title: "Sign in | CuTe Learning" }],
  [/^\/explore\/?$/i, {
    title: "Explore | CuTe Learning",
    description: "Posts and ideas from CuTe Learning teachers, parents and students.",
  }],
  [/^\/enroll\/?$/i, {
    title: "Enroll | CuTe Learning",
    description: "Join CuTe Learning's 1:1 online homeschooling for ages 4–19.",
  }],
];

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const plainText = (html, max = 160) => {
  const text = String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

// Cloudinary pictures as a small JPEG (WhatsApp skips very large images)
const shareImage = (url) => {
  if (!url || !/^https:\/\//i.test(url)) return SHARE_IMAGE;
  if (url.includes("res.cloudinary.com") && url.includes("/image/upload/") && !url.includes("c_limit,w_1200")) {
    return url.replace("/image/upload/", "/image/upload/c_limit,w_1200,h_1200,q_auto,f_jpg/");
  }
  return url;
};

const getJson = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(2500), headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res.json();
};

const metaFor = async (path) => {
  for (const [pattern, meta] of STATIC_PAGES) {
    if (pattern.test(path)) return { ...DEFAULT_META, ...meta };
  }

  const post = path.match(/^\/post\/([^/?#]+)\/?$/i);
  if (post) {
    try {
      const p = await getJson(`${API}posts/single/${encodeURIComponent(decodeURIComponent(post[1]))}`);
      const author = p?.userId?.name || p?.userId?.username || "CuTe Learning";
      return {
        title: p.title ? `${plainText(p.title, 90)} | ${author}` : `Post by ${author} | CuTe Learning`,
        description: plainText(p.content) || `A post by ${author} on CuTe Learning.`,
        image: shareImage(Array.isArray(p.images) ? p.images[0] : ""),
        type: "article",
      };
    } catch {
      return { ...DEFAULT_META, title: "A post on CuTe Learning" };
    }
  }

  const profile = path.match(/^\/profile\/([^/?#]+)\/?$/i);
  if (profile) {
    try {
      const data = await getJson(`${API}profile/${encodeURIComponent(decodeURIComponent(profile[1]))}`);
      const u = data?.user;
      if (!u) throw new Error("no user");
      const name = u.name || u.username;
      const role = u.role && u.role !== "User" ? u.role.toLowerCase() : "member";
      const posts = Array.isArray(u.posts) ? u.posts.length : 0;
      // The person's photo, except for students: children get the CuTe card instead
      const isStudent = String(u.role || "").toLowerCase() === "student";
      return {
        ...DEFAULT_META,
        title: `${name} | CuTe Learning`,
        description: `${name} is a ${role} on CuTe Learning${posts ? ` with ${posts} post${posts === 1 ? "" : "s"}` : ""}. See their posts and follow them.`,
        image: !isStudent && u.photo ? shareImage(u.photo) : SHARE_IMAGE,
        type: "profile",
      };
    } catch {
      return { ...DEFAULT_META, title: "A profile on CuTe Learning" };
    }
  }

  const syllabus = path.match(/^\/syllabus\/([^/?#]+)\/?$/i);
  if (syllabus) {
    try {
      const { syllabus: s } = await getJson(`${API}dashboard/tracker/shared/${encodeURIComponent(decodeURIComponent(syllabus[1]))}`);
      const subjects = s.topics.filter((t) => !t.parentId).map((t) => t.title);
      const list = subjects.length > 4 ? `${subjects.slice(0, 4).join(", ")} and ${subjects.length - 4} more` : subjects.join(", ");
      return {
        ...DEFAULT_META,
        title: `${plainText(s.name, 90)} syllabus | CuTe Learning`,
        description: plainText(`Shared by ${s.by}. ${list}. Copy it and tick topics as you learn.`, 200),
      };
    } catch {
      return { ...DEFAULT_META, title: "A syllabus on CuTe Learning" };
    }
  }

  return DEFAULT_META;
};

const metaTags = (meta, url) => {
  const tags = [
    ["name", "description", meta.description],
    ["property", "og:type", meta.type],
    ["property", "og:site_name", "CuTe Learning"],
    ["property", "og:locale", "en_IN"],
    ["property", "og:title", meta.title],
    ["property", "og:description", meta.description],
    ["property", "og:url", url],
    ["property", "og:image", meta.image],
    ...(meta.image === SHARE_IMAGE
      ? [["property", "og:image:width", "1200"], ["property", "og:image:height", "630"], ["property", "og:image:type", "image/jpeg"]]
      : []),
    ["property", "og:image:alt", meta.title],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:title", meta.title],
    ["name", "twitter:description", meta.description],
    ["name", "twitter:image", meta.image],
  ];
  return tags.map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`).join("\n    ");
};

// Swap the default block in index.html (between the share-meta comments) for this page's tags
export const renderPreview = (indexHtml, meta, url) => {
  const block = `<!-- share-meta:start -->\n    ${metaTags(meta, url)}\n    <!-- share-meta:end -->`;
  let html = indexHtml.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(meta.title)}</title>`);
  if (/<!-- share-meta:start -->[\s\S]*?<!-- share-meta:end -->/.test(html)) {
    html = html.replace(/<!-- share-meta:start -->[\s\S]*?<!-- share-meta:end -->/, block);
  } else {
    html = html.replace(/<meta name="description"[^>]*>/i, "").replace(/<\/head>/i, `    ${block}\n  </head>`);
  }
  return html;
};

const FALLBACK_INDEX = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><title>CuTe Learning</title></head><body><p><a href="${APP_URL}">Open CuTe Learning</a></p></body></html>`;

export default async function handler(req, res) {
  const raw = typeof req.query?.path === "string" ? req.query.path : "/";
  const path = raw.startsWith("/") ? raw.slice(0, 300) : `/${raw.slice(0, 300)}`;
  const url = `${APP_URL}${path.replace(/^\/+/, "/")}`;

  let indexHtml = FALLBACK_INDEX;
  try {
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const r = await fetch(`https://${host}/index.html`, { signal: AbortSignal.timeout(2500) });
    if (r.ok) indexHtml = await r.text();
  } catch {
    // keep the small fallback page; bots only need the tags
  }

  const meta = await metaFor(path);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400");
  res.status(200).send(renderPreview(indexHtml, meta, url));
}
