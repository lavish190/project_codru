const techExceptions = {
  "Macos": "macOS",
  "Ios": "iOS",
  "Ui/Ux": "UI/UX",
  "Ui": "UI",
  "Ux": "UX",
  "Javascript": "JavaScript",
  "Typescript": "TypeScript",
  "Node.Js": "Node.js",
  "Nodejs": "Node.js",
  "Reactjs": "ReactJS",
  "Nextjs": "Next.js",
  "Mysql": "MySQL",
  "Mongodb": "MongoDB",
  "Postgresql": "PostgreSQL",
  "Api": "API",
  "Aws": "AWS",
  "Php": "PHP",
  "Html": "HTML",
  "Css": "CSS",
  "Ai": "AI",
  "Ml": "ML",

  // === FRAMEWORKS, STACKS & LIBRARIES ===
  "Mern": "MERN",
  "Mean": "MEAN",
  "Lamp": "LAMP",
  "Vue.Js": "Vue.js",
  "Vuejs": "Vue.js",
  "Angularjs": "AngularJS",
  "Jquery": "jQuery",
  "Three.Js": "Three.js",
  "Threejs": "Three.js",
  "Nuxt.Js": "Nuxt.js",
  "Nuxtjs": "Nuxt.js",
  "Gatsbyjs": "GatsbyJS",
  "Nestjs": "NestJS",
  "Django": "Django",

  // === CLOUD, OPS & PLATFORMS ===
  "Iot": "IoT",
  "Github": "GitHub",
  "Gitlab": "GitLab",
  "Devops": "DevOps",
  "Mlops": "MLOps",
  "Gcp": "GCP",
  "Saas": "SaaS",
  "Paas": "PaaS",
  "Iaas": "IaaS",
  "Vm": "VM",
  "Os": "OS",
  "Vpn": "VPN",
  "Ide": "IDE",
  "Sdk": "SDK",

  // === DATABASES ===
  "Sql": "SQL",
  "Nosql": "NoSQL",
  "Graphql": "GraphQL",
  "Mariadb": "MariaDB",
  "Dynamodb": "DynamoDB",
  "Sqlite": "SQLite",

  // === FILE TYPES ===
  "Pdf": "PDF",
  "Json": "JSON",
  "Xml": "XML",
  "Csv": "CSV",
  "Svg": "SVG",
  "Png": "PNG",
  "Jpg": "JPG",
  "Jpeg": "JPEG",
  "Gif": "GIF",

  // === BUSINESS, MARKETING & ANALYTICS ===
  "Hr": "HR",
  "Pr": "PR",
  "Qa": "QA",
  "Seo": "SEO",
  "Sem": "SEM",
  "Ppc": "PPC",
  "B2B": "B2B",
  "B2b": "B2B",
  "B2C": "B2C",
  "B2c": "B2C",
  "Roi": "ROI",
  "Kpi": "KPI",
  "Crm": "CRM",
  "Erp": "ERP",

  // === ROLES & TITLES ===
  "Ceo": "CEO",
  "Cto": "CTO",
  "Cfo": "CFO",
  "Coo": "COO",
  "Cmo": "CMO",
  "Vp": "VP",

  // === DEGREES & ACADEMIA ===
  "Mba": "MBA",
  "Bba": "BBA",
  "Btech": "BTech",
  "Mtech": "MTech",
  "Bsc": "BSc",
  "Msc": "MSc",
  "Phd": "PhD",

  // === GRAMMAR & PREPOSITIONS ===
  "And": "and",
  "Or": "or",
  "Of": "of",
  "The": "the",
  "In": "in",
  "For": "for",
  "To": "to",
  "With": "with",
  "On": "on",
  "At": "at"
};

// ==========================================
// TITLE CASE FORMATTER
// ==========================================
const toTitleCase = (str) => {
  if (!str) return "";

  let formattedStr = str.toLowerCase().replace(/\b\w/g, s => s.toUpperCase());

  for (const [wrongCase, correctCase] of Object.entries(techExceptions)) {
    const regex = new RegExp(`\\b${wrongCase}\\b`, 'g');
    formattedStr = formattedStr.replace(regex, correctCase);
  }

  const wordsToRemove = [
    "Internship",
    "Intern",
    "Training",
    "Program",
    "Course",
    "Certification",
    "Certificate"
  ];

  wordsToRemove.forEach(word => {
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    formattedStr = formattedStr.replace(regex, "");
  });

  return formattedStr.replace(/\s+/g, " ").trim();
};

// ==========================================
// HTML ENTITY DECODER (Runs ONLY after tags are stripped)
// ==========================================
const decodeHtmlEntities = (str) => {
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
// TIPTAP HTML -> LINKEDIN & FACEBOOK PLAIN TEXT
// ==========================================
const formatHtmlForLinkedIn = (html) => {
  if (!html) return "";

  // Legacy plain-text fallback (no HTML tags)
  if (!/<[a-z][\s\S]*>/i.test(html)) {
    return decodeHtmlEntities(html).replace(/\r\n?/g, "\n").trim();
  }

  let text = html.replace(/\r\n?/g, "");

  // 1. Preserve custom link URLs: <a href="url">Label</a> -> "Label (url)" without duplicating raw URLs
  text = text.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, innerHtml) => {
    const plainLabel = decodeHtmlEntities(innerHtml.replace(/<[^>]+>/g, "")).trim();
    const plainHref = decodeHtmlEntities(href).trim();

    if (!plainHref || /^(mailto:|tel:|#|javascript:)/i.test(plainHref)) {
      return innerHtml;
    }
    if (!plainLabel || plainLabel === plainHref || plainLabel.includes(plainHref)) {
      return innerHtml || href;
    }
    return `${innerHtml} (${href})`;
  });

  // Helper to flatten Tiptap's nested <li><p>...</p></li> without decoding entities early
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

  // 4. Blockquotes, Headings, Dividers, and Code Blocks -> flat <p> blocks
  text = text.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
    if (/<p[\s>]/i.test(inner)) {
      return inner.replace(/<p([^>]*)>([\s\S]*?)<\/p>/gi, "<p$1>▎ $2</p>");
    }
    return `<p>▎ ${inner.trim()}</p>`;
  });
  text = text.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => {
    return `<p>${inner.replace(/\n/g, "<br>")}</p>`;
  });
  text = text.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, "<p>$1</p>");
  text = text.replace(/<hr\s*\/?>/gi, "<p>---</p>");
  
  // 5. Convert <p> and <div> to newlines, preserving empty paragraphs as a placeholder
  const BLANK_P = "__CUTE_EMPTY_PARAGRAPH__";
  text = text.replace(/<p[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, `<p>${BLANK_P}</p>`);
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<\/(?:p|div)>\s*<(?:p|div)[^>]*>/gi, "\n\n");
  text = text.replace(/<\/?(?:p|div)[^>]*>/gi, "");
  text = text.replace(new RegExp(`\\n?${BLANK_P}\\n?`, "g"), "\n");

  // 6. Strip remaining inline tags (<strong>, <em>, <u>, <span>, etc.)
  text = text.replace(/<[^>]+>/g, "");

  // 7. Decode HTML entities LAST so "<" or ">" in post text is never deleted as a tag
  text = decodeHtmlEntities(text);

  // 8. Trim trailing spaces per line and allow double/triple spacing while capping runaway gaps
  text = text
    .split("\n")
    .map(line => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{4,}/g, "\n\n\n");

  return text.trim();
};

module.exports = {
  toTitleCase,
  formatHtmlForLinkedIn
};
