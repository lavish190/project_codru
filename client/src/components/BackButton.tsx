import { ChevronLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";

// "Back" for pages opened from inside the app (profiles, search results). Installed apps have
// no browser Back button, so these pages need their own. Goes to the previous app page, or
// to `fallback` when the page was opened directly (a shared link).
const BackButton = ({ fallback = "/", className = "" }: { fallback?: string; className?: string }) => {
  const navigate = useNavigate();
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  };
  return (
    <button
      type="button"
      onClick={goBack}
      className={`flex items-center gap-1.5 font-bold text-gray-600 hover:text-brand-blue transition-colors px-3 py-1.5 rounded-full hover:bg-white border border-transparent hover:border-gray-200 ${className}`}
    >
      <ChevronLeft size={20} /> Back
    </button>
  );
};

export default BackButton;
