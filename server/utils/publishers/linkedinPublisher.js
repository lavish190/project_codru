const SocialConnection = require('../../models/SocialConnection');
const { formatHtmlForLinkedIn } = require('../formatters');
const { uploadImageToLinkedIn } = require('../linkedinHelper');

const publishToLinkedIn = async (post) => {
  const connection = await SocialConnection.findOne({ userId: post.userId, provider: 'linkedin' });
  
  if (!connection || !connection.accessToken) {
    throw new Error("LinkedIn token not found or expired.");
  }
  if (connection.tokenExpiresAt && new Date(connection.tokenExpiresAt).getTime() <= Date.now()) {
    throw new Error("LinkedIn connection expired. Reconnect LinkedIn in Integrations.");
  }

  const plainTextContent = formatHtmlForLinkedIn(post.content || '');
  
  let specificContent = {
    "com.linkedin.ugc.ShareContent": {
      shareCommentary: { text: plainTextContent },
      shareMediaCategory: "NONE"
    }
  };

  // 1. Process Images if they exist
  if (post.images && post.images.length > 0) {
    console.log(`[LinkedIn] Processing ${post.images.length} images for post ${post._id}`);
    const uploadPromises = post.images.map(url => 
      uploadImageToLinkedIn(url, connection.accessToken, connection.providerAccountId)
    );
    const assetUrns = await Promise.all(uploadPromises);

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
    throw new Error(errData.message || "LinkedIn API Error");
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