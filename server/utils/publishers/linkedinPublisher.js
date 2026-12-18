const SocialConnection = require('../../models/SocialConnection');
const { formatHtmlForLinkedIn } = require('../formatters');
const { uploadImageToLinkedIn } = require('../linkedinHelper');
const { SOCIAL_LIMITS } = require('../socialLimits');

const reconnectError = (message) => {
  const err = new Error(message);
  err.needsReconnect = true;
  return err;
};

const publishToLinkedIn = async (post) => {
  const connection = await SocialConnection.findOne({ userId: post.userId, provider: 'linkedin' });
  
  if (!connection || !connection.accessToken) {
    throw reconnectError("LinkedIn is not connected. Connect it in Integrations.");
  }
  if (connection.tokenExpiresAt && new Date(connection.tokenExpiresAt).getTime() <= Date.now()) {
    throw reconnectError("LinkedIn connection expired. Reconnect LinkedIn in Integrations.");
  }

  const plainTextContent = formatHtmlForLinkedIn(post.content || '');
  // LinkedIn's API accepts longer text than its own post box allows, so we stop it here.
  if (plainTextContent.length > SOCIAL_LIMITS.linkedin.maxChars) {
    throw new Error(`Post is ${plainTextContent.length} characters; LinkedIn allows ${SOCIAL_LIMITS.linkedin.maxChars}.`);
  }
  const images = (post.images || []).slice(0, SOCIAL_LIMITS.linkedin.maxImages);
  
  let specificContent = {
    "com.linkedin.ugc.ShareContent": {
      shareCommentary: { text: plainTextContent },
      shareMediaCategory: "NONE"
    }
  };

  // 1. Upload the images (one image, or several shown as a gallery on LinkedIn)
  if (images.length > 0) {
    console.log(`[LinkedIn] Processing ${images.length} images for post ${post._id}`);
    let assetUrns;
    try {
      assetUrns = await Promise.all(images.map(url =>
        uploadImageToLinkedIn(url, connection.accessToken, connection.providerAccountId)
      )); // Promise.all keeps the order the user chose
    } catch (err) {
      if (err.status === 401) throw reconnectError("LinkedIn refused the login. Reconnect LinkedIn in Integrations.");
      throw err;
    }

    specificContent["com.linkedin.ugc.ShareContent"].shareMediaCategory = "IMAGE";
    specificContent["com.linkedin.ugc.ShareContent"].media = assetUrns.map(urn => ({
      status: "READY",
      media: urn
    }));
  }

  // 2. Fire to LinkedIn API
  const linkedInRes = await fetch('https://api.linkedin.com/v2/ugcPosts', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${connection.accessToken}`,
      'Content-Type': 'application/json',
      'X-Restli-Protocol-Version': '2.0.0'
    },
    body: JSON.stringify({
      author: connection.providerAccountId,
      lifecycleState: 'PUBLISHED',
      specificContent: specificContent,
      visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' }
    })
  });

  if (!linkedInRes.ok) {
    const errData = await linkedInRes.json().catch(() => ({}));
    if (linkedInRes.status === 401) throw reconnectError("LinkedIn refused the login. Reconnect LinkedIn in Integrations.");
    throw new Error(errData.message || `LinkedIn API Error (${linkedInRes.status})`);
  }

  // The new post's URN, kept so the LinkedIn copy can be removed when the post is deleted
  const data = await linkedInRes.json().catch(() => ({}));
  return linkedInRes.headers.get('x-restli-id') || data.id || null;
};

// Removes a post we made on LinkedIn. Best effort: returns false if it couldn't.
const deleteFromLinkedIn = async ({ userId, postUrn }) => {
  if (!postUrn) return false;
  const connection = await SocialConnection.findOne({ userId, provider: 'linkedin' });
  if (!connection || !connection.accessToken) return false;
  const res = await fetch(`https://api.linkedin.com/v2/ugcPosts/${encodeURIComponent(postUrn)}`, {
    method: 'DELETE',
    headers: {
      'Authorization': `Bearer ${connection.accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0'
    }
  });
  if (!res.ok && res.status !== 404) {
    console.error(`[LinkedIn] Could not delete ${postUrn}: ${res.status}`);
    return false;
  }
  return true;
};

module.exports = {
  publishToLinkedIn,
  deleteFromLinkedIn
};