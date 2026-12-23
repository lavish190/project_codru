import type { ReactNode } from "react";

// One title style for every dashboard page: round icon, title, small caps line under it,
// and the page's own buttons on the right (they drop under the title on phones).
interface PageHeaderProps {
  icon: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

const PageHeader = ({ icon, title, subtitle, actions, className = "" }: PageHeaderProps) => (
  <div className={`flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 ${className}`}>
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-11 h-11 rounded-full bg-orange-50 text-brand-orange flex items-center justify-center shrink-0 [&>svg]:w-5 [&>svg]:h-5">
        {icon}
      </div>
      <div className="min-w-0">
        <h2 className="text-xl md:text-2xl font-display font-bold text-gray-900 leading-tight truncate">{title}</h2>
        {subtitle && (
          <div className="text-xs font-bold text-gray-500 uppercase tracking-widest mt-0.5 md:truncate">{subtitle}</div>
        )}
      </div>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">{actions}</div>}
  </div>
);

export default PageHeader;

// Buttons that sit in the header, so every page's main action looks the same
export const headerButtonPrimary =
  "inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-brand-blue text-white text-sm font-bold shadow-md shadow-brand-blue/20 hover:bg-blue-700 transition disabled:opacity-60";
export const headerButtonSecondary =
  "inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-gray-700 text-sm font-bold border border-gray-200 hover:border-brand-blue hover:text-brand-blue transition disabled:opacity-60";
