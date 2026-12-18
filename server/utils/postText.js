// Plain text and hashtags of a post, for the smart feed.
const { formatHtmlForLinkedIn } = require("./formatters");

// Same plain text we send to LinkedIn, then fancy bold/italic letters turned back into
// normal ones (NFKC) so the model reads real words.
const postPlainText = (post) => {
  const text = formatHtmlForLinkedIn(post?.content || "").normalize("NFKC");
  return [post?.title, text].filter(Boolean).join("\n").trim();
};

// Free-form hashtags the author wrote: #word in any language, lowercased, max 20.
const extractHashtags = (post) => {
  const text = postPlainText(post);
  const tags = new Set();
  const re = /(^|[^\p{L}\p{M}\p{N}_&])#([\p{L}\p{M}\p{N}_]{2,50})/gu;
  let m;
  while ((m = re.exec(text)) !== null) {
    tags.add(m[2].toLowerCase());
    if (tags.size >= 20) break;
  }
  return [...tags];
};

// comments + replies (replies are one level deep)
const countComments = (comments) =>
  (comments || []).reduce((sum, c) => sum + 1 + ((c && c.replies) ? c.replies.length : 0), 0);

const lastCommentTime = (comments) => {
  let latest = null;
  for (const c of comments || []) {
    for (const item of [c, ...((c && c.replies) || [])]) {
      const t = item && (item.createdAt || item.updatedAt);
      if (t && (!latest || new Date(t) > latest)) latest = new Date(t);
    }
  }
  return latest;
};

module.exports = { postPlainText, extractHashtags, countComments, lastCommentTime };
