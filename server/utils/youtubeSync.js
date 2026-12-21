// Copies the company channel's public videos into MongoDB for the website's "Real classes" gallery.
// Reads only public data with an API key (no sign-in, no Google audit needed):
//   YOUTUBE_API_KEY      key from Google Cloud with "YouTube Data API v3" enabled
//   YOUTUBE_CHANNEL_ID   the channel id (UC...), or YOUTUBE_CHANNEL_HANDLE (e.g. @curiousteamlearning)
// Subjects come from the channel's playlists (playlist title = subject). Only videos that sit in a
// subject playlist are shown, so other uploads (e.g. older homeschooling reels) stay off the gallery.
// Videos in a playlist named "Shorts", or in any playlist listed in YOUTUBE_GALLERY_EXCLUDE_PLAYLISTS
// (comma separated titles), are hidden from the site. Scheduled videos stay private until YouTube releases
// them, so they only appear here once they are live.
const slugify = require("slugify");
const ClassVideo = require("../models/classVideoSchema");

const API = "https://www.googleapis.com/youtube/v3";
const SHORTS_PLAYLIST = "shorts";
const excludedPlaylists = () => new Set(
  [SHORTS_PLAYLIST, ...(process.env.YOUTUBE_GALLERY_EXCLUDE_PLAYLISTS || "").split(",")]
    .map((t) => t.trim().toLowerCase()).filter(Boolean),
);

const yt = async (path, params) => {
  const url = new URL(`${API}/${path}`);
  Object.entries({ ...params, key: process.env.YOUTUBE_API_KEY }).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok) throw new Error(`YouTube ${path}: ${data?.error?.message || res.status}`);
  return data;
};

// Follows nextPageToken until every item is read.
const allPages = async (path, params) => {
  const items = [];
  let pageToken;
  do {
    const data = await yt(path, { ...params, maxResults: 50, ...(pageToken ? { pageToken } : {}) });
    items.push(...(data.items || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return items;
};

// "PT1M5S" -> 65
const isoSeconds = (iso = "") => {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
};

const channelParams = () => process.env.YOUTUBE_CHANNEL_ID
  ? { id: process.env.YOUTUBE_CHANNEL_ID }
  : { forHandle: process.env.YOUTUBE_CHANNEL_HANDLE };

const uniqueSlug = async (title, youtubeId) => {
  // Cut at 70 characters without leaving a dash at the end ("...ask-your-")
  const base = slugify(title, { lower: true, strict: true }).slice(0, 70).replace(/-+$/, "") || "class";
  const taken = await ClassVideo.exists({ slug: base, youtubeId: { $ne: youtubeId } });
  return taken ? `${base}-${youtubeId.slice(0, 4).toLowerCase()}` : base;
};

/** Returns { added, updated, hidden }. Never throws when the keys are missing; it just skips. */
const syncYouTubeVideos = async () => {
  if (!process.env.YOUTUBE_API_KEY || !(process.env.YOUTUBE_CHANNEL_ID || process.env.YOUTUBE_CHANNEL_HANDLE)) {
    return { skipped: true, added: 0, updated: 0, hidden: 0 };
  }

  const channel = (await yt("channels", { part: "id,contentDetails", ...channelParams() })).items?.[0];
  if (!channel) throw new Error("YouTube channel not found");

  const uploads = await allPages("playlistItems", {
    part: "contentDetails", playlistId: channel.contentDetails.relatedPlaylists.uploads,
  });
  const ids = uploads.map((i) => i.contentDetails.videoId);

  // videoId -> subject (first class playlist), plus the set of excluded videos (Shorts etc.)
  const subjectOf = new Map();
  const shorts = new Set();
  const excluded = excludedPlaylists();
  const playlists = await allPages("playlists", { part: "snippet", channelId: channel.id });
  for (const pl of playlists) {
    const name = (pl.snippet.title || "").trim();
    const items = await allPages("playlistItems", { part: "contentDetails", playlistId: pl.id });
    for (const it of items) {
      const vid = it.contentDetails.videoId;
      if (excluded.has(name.toLowerCase())) shorts.add(vid);
      else if (!subjectOf.has(vid)) subjectOf.set(vid, name);
    }
  }

  let added = 0, updated = 0;
  const now = new Date();
  for (let i = 0; i < ids.length; i += 50) {
    const batch = await yt("videos", { part: "snippet,contentDetails,status", id: ids.slice(i, i + 50).join(",") });
    for (const v of batch.items || []) {
      const isPublic = v.status?.privacyStatus === "public";
      const fields = {
        title: v.snippet.title,
        description: v.snippet.description || "",
        subject: subjectOf.get(v.id) || "",
        durationSec: isoSeconds(v.contentDetails?.duration),
        publishedAt: new Date(v.snippet.publishedAt),
        // Not in any class playlist = not a class video (e.g. homeschooling reels): keep it off the site.
        hidden: !isPublic || shorts.has(v.id) || !subjectOf.has(v.id),
        lastSeenAt: now,
      };
      const existing = await ClassVideo.findOne({ youtubeId: v.id });
      if (existing) {
        const changed = ["title", "description", "subject", "durationSec", "hidden"].some((k) => existing[k] !== fields[k]);
        await ClassVideo.updateOne({ _id: existing._id }, { $set: fields });
        if (changed) updated++;
      } else {
        await ClassVideo.create({ youtubeId: v.id, slug: await uniqueSlug(fields.title, v.id), ...fields });
        if (!fields.hidden) added++;
      }
    }
  }

  // Deleted or made private on YouTube: hide it rather than delete, so its page can come back.
  const gone = await ClassVideo.updateMany({ youtubeId: { $nin: ids }, hidden: false }, { $set: { hidden: true } });
  return { added, updated, hidden: gone.modifiedCount || 0 };
};

module.exports = { syncYouTubeVideos, isoSeconds };
