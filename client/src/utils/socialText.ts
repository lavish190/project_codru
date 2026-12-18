// Turns the post editor's HTML into the plain text we send to LinkedIn and Facebook,
// so the form can count characters the same way the server does.
// Copied from server/utils/formatters.js (formatHtmlForLinkedIn): keep the two in step.
/* eslint-disable @typescript-eslint/no-explicit-any */

export const SOCIAL_LIMITS = {
  linkedin: { label: "LinkedIn", maxChars: 3000 },
  facebook: { label: "Facebook", maxChars: 63206 },
} as const;

const decodeHtmlEntities = (str: any): string => {
  if (!str) return "";
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/gi, "&");
};

// ==========================================
// UNICODE RICH-TEXT CONVERTER (Sans-Serif)
// ==========================================
const mapCharToUnicode = (ch: string, { bold, italic, underline, strike }: any): string => {
  if (/\s/.test(ch)) return ch;

  const code = ch.codePointAt(0);
  let out = ch;

  if (bold && italic) {
    if (code >= 0x41 && code <= 0x5A) out = String.fromCodePoint(0x1D63C + (code - 0x41));      // 𝘼-𝙕
    else if (code >= 0x61 && code <= 0x7A) out = String.fromCodePoint(0x1D656 + (code - 0x61)); // 𝙖-𝙯
    else if (code >= 0x30 && code <= 0x39) out = String.fromCodePoint(0x1D7EC + (code - 0x30)); // 𝟬-𝟵
  } else if (bold) {
    if (code >= 0x41 && code <= 0x5A) out = String.fromCodePoint(0x1D5D4 + (code - 0x41));      // 𝗔-𝗭
    else if (code >= 0x61 && code <= 0x7A) out = String.fromCodePoint(0x1D5EE + (code - 0x61)); // 𝗮-𝘇
    else if (code >= 0x30 && code <= 0x39) out = String.fromCodePoint(0x1D7EC + (code - 0x30)); // 𝟬-𝟵
  } else if (italic) {
    if (code >= 0x41 && code <= 0x5A) out = String.fromCodePoint(0x1D608 + (code - 0x41));      // 𝘈-𝘡
    else if (code >= 0x61 && code <= 0x7A) out = String.fromCodePoint(0x1D622 + (code - 0x61)); // 𝘢-𝘻
  }

  if (underline) out += "\u0332"; // Combining Low Line
  if (strike) out += "\u0336";    // Combining Long Stroke Overlay

  return out;
};

// Protects URLs, emails, @mentions, and #hashtags from Unicode conversion so they stay clickable
const PROTECTED_TOKEN_REGEX = /(https?:\/\/[^\s<>)]+|www\.[^\s<>)]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|[@#][\w.]+)/g;

const applyUnicodeStyles = (str: string, styleState: any): string => {
  if (!styleState.bold && !styleState.italic && !styleState.underline && !styleState.strike) {
    return str;
  }

  let result = "";
  let lastIndex = 0;
  PROTECTED_TOKEN_REGEX.lastIndex = 0;
  let match;

  const transformSegment = (segment) => {
    let styled = "";
    for (const ch of segment) {
      styled += mapCharToUnicode(ch, styleState);
    }
    return styled;
  };

  while ((match = PROTECTED_TOKEN_REGEX.exec(str)) !== null) {
    if (match.index > lastIndex) {
      result += transformSegment(str.slice(lastIndex, match.index));
    }
    result += match[0]; // Keep URL / @mention / #hashtag plain ASCII
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < str.length) {
    result += transformSegment(str.slice(lastIndex));
  }

  return result;
};

// Walks inline HTML tags, tracks nested formatting state, and decodes entities safely
const renderInlineHtmlToUnicode = (htmlFragment: any): string => {
  const state = { bold: 0, italic: 0, underline: 0, strike: 0, code: 0 };
  const protectedSpanStack = [];
  let output = "";

  const tokenRegex = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)|</g;
  let match;

  while ((match = tokenRegex.exec(htmlFragment)) !== null) {
    const [, slash, rawTagName, attrs, textChunk] = match;

    if (rawTagName) {
      const isClosing = Boolean(slash);
      const tag = rawTagName.toLowerCase();
      const delta = isClosing ? -1 : 1;

      if (tag === "strong" || tag === "b") {
        state.bold = Math.max(0, state.bold + delta);
      } else if (tag === "em" || tag === "i") {
        state.italic = Math.max(0, state.italic + delta);
      } else if (tag === "u" || tag === "ins") {
        state.underline = Math.max(0, state.underline + delta);
      } else if (tag === "s" || tag === "strike" || tag === "del") {
        state.strike = Math.max(0, state.strike + delta);
      } else if (tag === "code") {
        state.code = Math.max(0, state.code + delta);
      } else if (tag === "span") {
        if (!isClosing) {
          const isMentionOrHashtag = /data-type=["'](?:mention|hashtag)["']/i.test(attrs || "");
          protectedSpanStack.push(isMentionOrHashtag);
        } else if (protectedSpanStack.length > 0) {
          protectedSpanStack.pop();
        }
      }
    } else {
      const rawText = textChunk !== undefined ? textChunk : "<";
      const decoded = decodeHtmlEntities(rawText);
      const isProtected = state.code > 0 || protectedSpanStack.includes(true);

      output += isProtected
        ? decoded
        : applyUnicodeStyles(decoded, {
            bold: state.bold > 0,
            italic: state.italic > 0,
            underline: state.underline > 0,
            strike: state.strike > 0
          });
    }
  }

  return output;
};

// ==========================================
// TIPTAP HTML -> LINKEDIN & FACEBOOK UNICODE TEXT
// ==========================================
const formatHtmlForLinkedIn = (html: any): string => {
  if (!html) return "";

  // Legacy plain-text fallback (no HTML tags)
  if (!/<[a-z][\s\S]*>/i.test(html)) {
    return decodeHtmlEntities(html).replace(/\r\n?/g, "\n").trim();
  }

  let text = html.replace(/<!--[\s\S]*?-->/g, "").replace(/\r\n?/g, "");

  // 1. Preserve custom link URLs: <a href="url">Label</a> -> "Label (url)" without duplicating raw URLs
  text = text.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, innerHtml) => {
    const plainLabel = decodeHtmlEntities(innerHtml.replace(/<[^>]+>/g, "")).trim();
    const plainHref = decodeHtmlEntities(href).trim();

    if (!plainHref || /^(mailto:|tel:|#|javascript:)/i.test(plainHref)) {
      return innerHtml;
    }
    if (!plainLabel || plainLabel === plainHref || plainLabel.includes(plainHref)) {
      return plainHref;
    }
    return `${innerHtml} (${plainHref})`;
  });

  const normalizeListItem = (liInner) => {
    return liInner
      .replace(/<\/p>\s*<p[^>]*>/gi, "<br>")
      .replace(/<\/?p[^>]*>/gi, "")
      .trim();
  };

  // 2. Ordered Lists: Respect <ol start="2"> and <li value="2">
  text = text.replace(/<ol([^>]*)>([\s\S]*?)<\/ol>/gi, (_, olAttrs, olInner) => {
    const startMatch = olAttrs.match(/\bstart=["']?(\d+)["']?/i);
    let counter = startMatch ? parseInt(startMatch[1], 10) : 1;
    const items = [];

    olInner.replace(/<li([^>]*)>([\s\S]*?)<\/li>/gi, (__, liAttrs, liInner) => {
      const valMatch = liAttrs.match(/\bvalue=["']?(\d+)["']?/i);
      if (valMatch) counter = parseInt(valMatch[1], 10);
      items.push(`${counter++}. ${normalizeListItem(liInner)}`);
      return "";
    });

    return `<p>${items.join("<br>")}</p>`;
  });

  // 3. Unordered Lists
  text = text.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_, ulInner) => {
    const items = [];
    ulInner.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (__, liInner) => {
      items.push(`• ${normalizeListItem(liInner)}`);
      return "";
    });
    return `<p>${items.join("<br>")}</p>`;
  });

  // 4. Blockquotes, Code Blocks, Headings (auto-bolded), and Dividers -> flat <p> blocks
  text = text.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
    if (/<p[\s>]/i.test(inner)) {
      return inner.replace(/<p([^>]*)>([\s\S]*?)<\/p>/gi, "<p$1>▎ $2</p>");
    }
    return `<p>▎ ${inner.trim()}</p>`;
  });
  text = text.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => {
    return `<p><code>${inner.replace(/\n/g, "<br>")}</code></p>`;
  });
  text = text.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, "<p><strong>$1</strong></p>");
  text = text.replace(/<hr\s*\/?>/gi, "<p>---</p>");

  // 5. Deterministic Paragraph & Line-Break Spacing:
  //    - Shift+Enter (<br>)   -> "\n"     (new line, 0 blank lines)
  //    - Enter once (</p><p>) -> "\n\n"   (paragraph break, 1 blank line)
  //    - Enter twice (<p></p>)-> "\n\n\n" (extra spacer, 2 blank lines)
  const BLANK_P = "__CUTE_EMPTY_PARAGRAPH__";
  text = text.replace(/<p[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, `<p>${BLANK_P}</p>`);
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<\/(?:p|div)>\s*<(?:p|div)[^>]*>/gi, "\n\n");
  text = text.replace(/<\/?(?:p|div)[^>]*>/gi, "");
  text = text.replace(new RegExp(`\\n?${BLANK_P}\\n?`, "g"), "\n");

  // 6. Convert inline formatting tags (<strong>, <em>, <u>, <s>) to Unicode & decode HTML entities
  text = renderInlineHtmlToUnicode(text);

  // 7. Trim trailing spaces per line and cap runaway blank lines
  text = text
    .split("\n")
    .map(line => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{4,}/g, "\n\n\n");

  return text.trim();
};

export const toSocialText = (html: string): string => formatHtmlForLinkedIn(html || "");

// Counted like the LinkedIn and Facebook boxes count (string length), so styled letters
// and most emoji count as 2.
export const socialTextLength = (html: string): number => toSocialText(html).length;
