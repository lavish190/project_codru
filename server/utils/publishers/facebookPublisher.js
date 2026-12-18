const SocialConnection = require('../../models/SocialConnection');
const { formatHtmlForLinkedIn } = require('../formatters');
const { GRAPH_BASE } = require('../metaGraph');
const { socialImageUrl } = require('./media');
const { SOCIAL_LIMITS } = require('../socialLimits');

// Meta error codes that mean the saved login no longer works (expired, changed password,
// app removed, permission taken away). The user has to reconnect Facebook.
const RECONNECT_CODES = new Set([190, 102, 10, 200, 210]);

const graphError = (data, fallback) => {
  const e = data?.error || {};
  const err = new Error(e.message || fallback || "Facebook API error");
  err.code = e.code;
  if (RECONNECT_CODES.has(Number(e.code)) || (Number(e.code) >= 200 && Number(e.code) < 300)) {
    err.needsReconnect = true;
    err.message = `${err.message} Reconnect Facebook in Integrations.`;
  }
  return err;
};

const graphPost = async (path, body) => {
  const res = await fetch(`${GRAPH_BASE}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw graphError(data, `Facebook API error (${res.status})`);
  return data;
};

// Finds the Page and its token: the Page the post went to, else the default Page.
const getPage = async (userId, wantedPageId) => {
  const connection = await SocialConnection.findOne({ userId, provider: 'facebook' });
  if (!connection) {
    const err = new Error("Facebook is not connected. Connect it in Integrations.");
    err.needsReconnect = true;
    throw err;
  }
  if (connection.pages && connection.pages.length > 0) {
    const targetPageId = wantedPageId || connection.defaultPageId || connection.pages[0].pageId;
    const page = connection.pages.find(p => p.pageId === targetPageId);
    if (!page || !page.accessToken) {
      const err = new Error("The Facebook Page is no longer in your connection. Reconnect Facebook in Integrations.");
      err.needsReconnect = true;
      throw err;
    }
    return { pageId: page.pageId, pageToken: page.accessToken };
  }
  // Old connections saved before Pages were listed
  if (!connection.accessToken || !connection.providerAccountId) {
    const err = new Error("Facebook Page token not found. Reconnect Facebook in Integrations.");
    err.needsReconnect = true;
    throw err;
  }
  return { pageId: connection.providerAccountId, pageToken: connection.accessToken };
};

// Uploads one image as an unpublished Page photo and returns its id.
// Tries the resized copy first and the original link if Meta can't read that one.
const uploadPhoto = async (pageId, pageToken, imageUrl) => {
  const resized = socialImageUrl(imageUrl);
  try {
    const data = await graphPost(`${pageId}/photos`, { url: resized, published: false, access_token: pageToken });
    return data.id;
  } catch (err) {
    if (err.needsReconnect || resized === imageUrl) throw err;
    const data = await graphPost(`${pageId}/photos`, { url: imageUrl, published: false, access_token: pageToken });
    return data.id;
  }
};

// Posts to the user's Facebook Page: text, one image, or several images (shown as a gallery).
// Returns { postId, pageId }.
const publishToFacebook = async (post) => {
  const { pageId, pageToken } = await getPage(post.userId);
  const message = formatHtmlForLinkedIn(post.content || '');
  if (message.length > SOCIAL_LIMITS.facebook.maxChars) {
    throw new Error(`Post is longer than Facebook's ${SOCIAL_LIMITS.facebook.maxChars} characters.`);
  }

  const images = (post.images || []).slice(0, SOCIAL_LIMITS.facebook.maxImages);
  const payload = { access_token: pageToken };
  if (message) payload.message = message;

  if (images.length > 0) {
    console.log(`[Facebook] Uploading ${images.length} image(s) for post ${post._id}`);
    const mediaIds = [];
    for (const imageUrl of images) { // one by one keeps the order the user chose
      mediaIds.push(await uploadPhoto(pageId, pageToken, imageUrl));
    }
    payload.attached_media = mediaIds.map(id => ({ media_fbid: id }));
  }

  const data = await graphPost(`${pageId}/feed`, payload);
  return { postId: data.id || null, pageId };
};

// Changes the text of a post we made on the Page. Images can't be changed after posting.
const updateFacebookPost = async ({ userId, postId, pageId, content }) => {
  if (!postId) return false;
  const { pageToken } = await getPage(userId, pageId);
  const message = formatHtmlForLinkedIn(content || '');
  await graphPost(postId, { message, access_token: pageToken });
  return true;
};

// Removes a post we made on the Page. Best effort: returns false if it couldn't.
const deleteFromFacebook = async ({ userId, postId, pageId }) => {
  if (!postId) return false;
  try {
    const { pageToken } = await getPage(userId, pageId);
    const res = await fetch(`${GRAPH_BASE}/${encodeURIComponent(postId)}?access_token=${encodeURIComponent(pageToken)}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      // 100 = the post is already gone
      if (Number(data?.error?.code) === 100) return true;
      console.error(`[Facebook] Could not delete ${postId}: ${data?.error?.message || res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[Facebook] Could not delete ${postId}: ${err.message}`);
    return false;
  }
};

module.exports = {
  publishToFacebook,
  updateFacebookPost,
  deleteFromFacebook
};
