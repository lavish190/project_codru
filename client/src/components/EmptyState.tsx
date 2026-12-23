import type { ReactNode } from "react";

// "Nothing here yet" box used across dashboard pages
const EmptyState = ({ icon, title, text, action }: { icon: ReactNode; title: string; text?: ReactNode; action?: ReactNode }) => (
  <div className="flex flex-col items-center justify-center text-center bg-white rounded-3xl border border-gray-100 shadow-sm px-6 py-14">
    <div className="w-14 h-14 rounded-full bg-orange-50 text-brand-orange flex items-center justify-center mb-4 [&>svg]:w-6 [&>svg]:h-6">
      {icon}
    </div>
    <h3 className="text-lg font-display font-bold text-gray-800">{title}</h3>
    {text && <p className="text-sm text-gray-500 mt-1 max-w-sm">{text}</p>}
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export default EmptyState;
