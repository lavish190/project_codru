const { publishToLinkedIn, updateLinkedInPost, deleteFromLinkedIn } = require('./linkedinPublisher');
const { publishToFacebook, updateFacebookPost, deleteFromFacebook } = require('./facebookPublisher');
const sendAutoNotification = require('../notify');
// const { publishToInstagram } = require('./instagramPublisher');

const PLATFORM_NAMES = { linkedin: "LinkedIn", facebook: "Facebook" };

// Tells the author when a post could not go to LinkedIn or Facebook.
// A login problem opens Integrations (to reconnect); anything else opens My Posts.
const notifySocialFailure = async (app, post, platform, err) => {
  if (!app || !post?.userId) return;
  const name = PLATFORM_NAMES[platform] || platform;
  const reason = String(err?.message || "Unknown error").slice(0, 200);
  const message = err?.needsReconnect
    ? `🔗 Your post could not go to ${name}: the connection needs to be renewed. Reconnect ${name} in Integrations.`
    : `⚠️ Your post could not go to ${name}: ${reason}`;
  await sendAutoNotification(app, post.userId, message, err?.needsReconnect ? 'integrations' : 'my-posts', 'System')
    .catch((e) => console.error(`${name} failure notice failed:`, e.message));
};

module.exports = {
  publishToLinkedIn,
  updateLinkedInPost,
  deleteFromLinkedIn,
  publishToFacebook,
  updateFacebookPost,
  deleteFromFacebook,
  notifySocialFailure,
  // publishToInstagram
};
