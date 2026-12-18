import { useMemo } from "react";
import { SOCIAL_LIMITS, socialTextLength } from "../utils/socialText";

type Platform = keyof typeof SOCIAL_LIMITS;

// Returns a message when the text is too long for a platform the post goes to, else null.
export const socialLimitError = (html: string, platforms: { linkedin?: boolean; facebook?: boolean }): string | null => {
  const length = socialTextLength(html);
  for (const key of Object.keys(SOCIAL_LIMITS) as Platform[]) {
    if (!platforms[key]) continue;
    const { label, maxChars } = SOCIAL_LIMITS[key];
    if (length > maxChars) {
      return `${label} allows ${maxChars.toLocaleString("en-US")} characters. Please shorten the post by ${(length - maxChars).toLocaleString("en-US")}.`;
    }
  }
  return null;
};

// After an edit: says if LinkedIn/Facebook newly failed or the Facebook copy wasn't updated.
export const editSocialProblem = (before: any, after: any): string | null => {
  const failed = (["linkedin", "facebook"] as const)
    .filter((key) => after?.distribution?.[key]?.status === "failed" && before?.distribution?.[key]?.status !== "failed")
    .map((key) => `${SOCIAL_LIMITS[key].label}: ${after.distribution[key].errorLog || "please reconnect it in Integrations"}`);
  if (failed.length > 0) return `Post saved, but it could not go to ${failed.join(" · ")}`;
  return after?.socialWarning || null;
};

interface Props {
  html: string;
  linkedin?: boolean;
  facebook?: boolean;
  className?: string;
}

// Small "LinkedIn 1,240 / 3,000" counters for the platforms a post goes to.
// LinkedIn always shows once it is on; Facebook (63,206) only when the text gets close.
const SocialLengthCounter = ({ html, linkedin, facebook, className = "" }: Props) => {
  const length = useMemo(() => socialTextLength(html), [html]);
  const items = (Object.keys(SOCIAL_LIMITS) as Platform[])
    .filter((key) => (key === "linkedin" ? linkedin : facebook))
    .filter((key) => key === "linkedin" || length >= SOCIAL_LIMITS[key].maxChars * 0.8);
  if (items.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center justify-end gap-2 text-[11px] font-semibold ${className}`}>
      {items.map((key) => {
        const { label, maxChars } = SOCIAL_LIMITS[key];
        const over = length > maxChars;
        const near = !over && length >= maxChars * 0.9;
        const pct = Math.min(100, (length / maxChars) * 100);
        const color = over ? "text-red-600" : near ? "text-amber-600" : "text-gray-400";
        const bar = over ? "bg-red-500" : near ? "bg-amber-500" : key === "linkedin" ? "bg-[#0A66C2]" : "bg-[#1877F2]";
        return (
          <span key={key} className={`flex items-center gap-1.5 ${color}`} title={`${label} counts styled letters and most emoji as 2 characters`}>
            <span className="w-12 h-1 rounded-full bg-gray-100 overflow-hidden">
              <span className={`block h-full ${bar} transition-all`} style={{ width: `${pct}%` }} />
            </span>
            {label} {length.toLocaleString("en-US")} / {maxChars.toLocaleString("en-US")}
          </span>
        );
      })}
    </div>
  );
};

export default SocialLengthCounter;
