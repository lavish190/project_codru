// Limits for posts that also go to LinkedIn or Facebook.
// The text is measured after it is turned into the plain text we really send
// (bold/italic become Unicode letters, lists get bullets, links get "(url)").
const { formatHtmlForLinkedIn } = require("./formatters");

const SOCIAL_LIMITS = {
  // LinkedIn's post box allows 3,000 characters. The API does not stop longer text,
  // so we check it ourselves.
  linkedin: { label: "LinkedIn", maxChars: 3000, maxImages: 9 },
  // Facebook Page posts allow 63,206 characters.
  facebook: { label: "Facebook", maxChars: 63206, maxImages: 9 }
};

// Counted the way the LinkedIn and Facebook boxes count (JavaScript string length),
// so a styled letter or most emoji count as 2.
const socialTextLength = (html) => formatHtmlForLinkedIn(html || "").length;

const isSelected = (entry) => Boolean(entry && entry.status && entry.status !== "unselected");

// Returns an error message, or null when the post fits every platform it goes to.
// platforms: list of "linkedin" / "facebook" that the post will go to.
const checkSocialLimits = ({ content, images }, platforms) => {
  const length = socialTextLength(content);
  for (const key of platforms) {
    const limit = SOCIAL_LIMITS[key];
    if (!limit) continue;
    if (length > limit.maxChars) {
      return `This post is ${length.toLocaleString("en-US")} characters, but ${limit.label} allows ${limit.maxChars.toLocaleString("en-US")}. Please shorten it by ${(length - limit.maxChars).toLocaleString("en-US")}.`;
    }
    if ((images || []).length > limit.maxImages) {
      return `${limit.label} posts can have up to ${limit.maxImages} images.`;
    }
  }
  return null;
};

module.exports = { SOCIAL_LIMITS, socialTextLength, checkSocialLimits, isSelected };
