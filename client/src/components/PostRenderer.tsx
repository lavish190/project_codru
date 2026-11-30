import React, { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import DOMPurify from "dompurify";

interface PostRendererProps {
  content: string;
  className?: string;
}

const preparePostHtml = (htmlString: string): string => {
  if (typeof window === "undefined" || !htmlString) return htmlString;
  const doc = new DOMParser().parseFromString(htmlString, "text/html");

  // 1. Preserve empty paragraphs (<p></p>) and trailing Shift+Enter (<br>) breaks
  doc.body.querySelectorAll("p").forEach((p) => {
    const hasMedia = p.querySelector("img, hr");
    const cleanText = (p.textContent || "").replace(/\u00A0/g, "").trim();

    if (!hasMedia && !cleanText && !p.querySelector("br")) {
      p.innerHTML = "&nbsp;";
    } else if (p.lastChild && p.lastChild.nodeName === "BR") {
      p.appendChild(doc.createTextNode("\u00A0"));
    }
  });

  // 2. Lock in <ol start="N"> ordinal values directly on each <li> so CSS resets can never force 1.
  doc.body.querySelectorAll("ol").forEach((ol) => {
    const startAttr = parseInt(ol.getAttribute("start") || "1", 10);
    const start = Number.isNaN(startAttr) ? 1 : startAttr;
    let idx = 0;
    Array.from(ol.children).forEach((child) => {
      if (child.tagName === "LI") {
        if (!child.hasAttribute("value")) {
          child.setAttribute("value", String(start + idx));
        }
        idx += 1;
      }
    });
  });

  // 3. Highlight @mentions and #hashtags strictly inside text nodes (never inside style/href attributes)
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    const parentEl = current.parentElement;
    if (
      parentEl &&
      !parentEl.closest('a, code, pre, script, style, [data-type="mention"], [data-type="hashtag"]')
    ) {
      textNodes.push(current as Text);
    }
    current = walker.nextNode();
  }

  const tokenRegex = /(^|[\s\u00A0\u200B])(@[\w_.]+|#[\w_]+)/g;
  textNodes.forEach((node) => {
    const value = node.nodeValue || "";
    if (!tokenRegex.test(value)) return;
    tokenRegex.lastIndex = 0;

    const frag = doc.createDocumentFragment();
    let lastIdx = 0;
    let match: RegExpExecArray | null;

    while ((match = tokenRegex.exec(value)) !== null) {
      const [full, leading, token] = match;
      const tokenStart = match.index + leading.length;

      if (tokenStart > lastIdx) {
        frag.appendChild(doc.createTextNode(value.slice(lastIdx, tokenStart)));
      }

      const span = doc.createElement("span");
      if (token.startsWith("@")) {
        span.setAttribute("data-type", "mention");
        span.className = "text-brand-orange font-bold cursor-pointer hover:underline bg-brand-orange/10 px-1 rounded-md";
        span.setAttribute("style", "color: #ed7f23; font-weight: bold;");
      } else {
        span.setAttribute("data-type", "hashtag");
        span.className = "text-blue-500 font-bold cursor-pointer hover:underline bg-blue-500/10 px-1 rounded-md";
        span.setAttribute("style", "color: #3b82f6; font-weight: bold;");
      }
      span.textContent = token;
      frag.appendChild(span);

      lastIdx = match.index + full.length;
    }

    if (lastIdx < value.length) {
      frag.appendChild(doc.createTextNode(value.slice(lastIdx)));
    }

    node.parentNode?.replaceChild(frag, node);
  });

  return doc.body.innerHTML;
};

const PostRenderer: React.FC<PostRendererProps> = ({ content, className = "text-gray-800" }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const safeContent = content || "";
  const isHtml = /<[a-z][\s\S]*>/i.test(safeContent);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !isHtml) return;

    const handleLinkClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const mentionEl = target.closest('[data-type="mention"]') as HTMLElement | null;
      if (mentionEl) {
        e.stopPropagation();
        const username = mentionEl.getAttribute("data-id") || mentionEl.textContent?.replace(/^@/, "").trim();
        if (username) navigate(`/profile/${username}`);
        return;
      }

      const hashtagEl = target.closest('[data-type="hashtag"]') as HTMLElement | null;
      if (hashtagEl) {
        e.stopPropagation();
        const tag = hashtagEl.getAttribute("data-id") || hashtagEl.textContent?.replace(/^#/, "").trim();
        if (tag) navigate(`/explore?tag=${tag}`);
      }
    };

    container.addEventListener("click", handleLinkClick);
    return () => container.removeEventListener("click", handleLinkClick);
  }, [navigate, isHtml, safeContent]);

  const renderTextWithMentions = (text: string) => {
    if (!text) return null;
    const parts = text.split(/(@[\w_.]+)|(#[\w_]+)/g).filter(Boolean);
    
    return parts.map((part, i) => {
      if (part.startsWith('@')) {
        return (
          <span 
            key={i} 
            onClick={(e) => { e.stopPropagation(); navigate(`/profile/${part.replace("@", "")}`); }}
            className="text-brand-orange font-bold cursor-pointer hover:underline bg-brand-orange/10 px-1 rounded-md inline-block"
          >
            {part}
          </span>
        );
      }
      if (part.startsWith('#')) {
        return (
          <span 
            key={i} 
            onClick={(e) => { e.stopPropagation(); navigate(`/explore?tag=${part.replace("#", "")}`); }}
            className="text-blue-500 font-bold cursor-pointer hover:underline bg-blue-500/10 px-1 rounded-md inline-block"
          >
            {part}
          </span>
        );
      }
      return <span key={i}>{part}</span>;
    });
  };

  const rawContent = isHtml ? preparePostHtml(safeContent) : safeContent;

  const sanitizedContent = DOMPurify.sanitize(rawContent, {
    ADD_ATTR: ['data-type', 'data-id', 'data-label', 'target', 'rel', 'class', 'style', 'start', 'value', 'type'],
    ADD_TAGS: ['span', 'div', 'p', 'ul', 'ol', 'li', 'strong', 'em', 'u', 's', 'a', 'br', 'blockquote', 'pre', 'code', 'hr', 'mark'],
    ALLOWED_URI_REGEXP: /^(https?|mailto|tel|data:image\/)/i 
  });

  return (
    <>
      <style>
        {`
          .tiptap-content ul { list-style-type: disc; padding-left: 1.5rem; margin-bottom: 0.75rem; }
          .tiptap-content ol { list-style-type: decimal; padding-left: 1.5rem; margin-bottom: 0.75rem; }
          .tiptap-content p { margin-bottom: 0.75rem; min-height: 1.5em; }
          .tiptap-content li { margin-bottom: 0.15rem; }
          .tiptap-content p:last-child { margin-bottom: 0; }
          .tiptap-content li > p { min-height: 0; margin-bottom: 0.25rem; }
          .tiptap-content li > p:last-child { margin-bottom: 0; }
          .tiptap-content strong { font-weight: bold; }
          .tiptap-content em { font-style: italic; }
          .tiptap-content u { text-decoration: underline; }
          .tiptap-content s { text-decoration: line-through; }
          .tiptap-content blockquote { border-left: 3px solid #ed7f23; background: #fff7ed; padding: 0.5rem 0.85rem; margin: 0.75rem 0; border-radius: 0 0.5rem 0.5rem 0; font-style: italic; }
          .tiptap-content a { color: #1765a4; text-decoration: underline; cursor: pointer; word-break: break-word; }
          .tiptap-content [data-type="mention"] { background-color: rgba(237, 127, 35, 0.1); border-radius: 0.375rem; padding: 0.125rem 0.375rem; }
          .tiptap-content [data-type="mention"]:hover { text-decoration: underline; }
          .tiptap-content [data-type="hashtag"] { background-color: rgba(59, 130, 246, 0.1); border-radius: 0.375rem; padding: 0.125rem 0.375rem; }
          .tiptap-content [data-type="hashtag"]:hover { text-decoration: underline; }
        `}
      </style>
      
      {isHtml ? (
        <div 
          ref={containerRef}
          className={`tiptap-content text-[15px] sm:text-base leading-relaxed break-words ${className}`}
          dangerouslySetInnerHTML={{ __html: sanitizedContent }}
        />
      ) : (
        <div className={`text-[15px] sm:text-base leading-relaxed whitespace-pre-wrap break-words ${className}`}>
          {renderTextWithMentions(safeContent)}
        </div>
      )}
    </>
  );
};

export default PostRenderer;
