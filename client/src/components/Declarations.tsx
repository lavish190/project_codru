import type { ReactNode } from "react";
import { Checkbox } from "@mui/material";
import { CheckCircle2, ShieldCheck, Video } from "lucide-react";

// The two declarations. The compulsory one is agreed to once, when the account is made
// (AgreementTick, GoogleAgreement). The profile shows both (Declarations).

const PRIVACY_URL = "https://curiousteamlearning.com/privacy_policy";
const AGREEMENT = "My details are correct, and I agree to follow all platform rules. Breaking them can get my account suspended.";

const PrivacyLink = () => (
  <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="font-bold text-brand-blue hover:underline">Privacy Policy</a>
);

const Tick = ({ checked, onChange, ...rest }: { checked: boolean; onChange: (checked: boolean) => void; required?: boolean; disabled?: boolean }) => (
  <Checkbox
    {...rest} checked={checked} onChange={(e) => onChange(e.target.checked)}
    sx={{ p: "2px", color: "#ed7f23", "&.Mui-checked": { color: "#ed7f23" } }}
  />
);

/** For every form that makes a new account */
export const AgreementTick = ({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) => (
  <div className="w-full rounded-xl border border-orange-100 bg-orange-50/60 p-3.5 text-left">
    <label className="flex cursor-pointer items-start gap-2.5">
      <Tick checked={checked} onChange={onChange} required />
      <span className="pt-0.5 text-sm leading-relaxed text-gray-700">{AGREEMENT}</span>
    </label>
    <p className="mt-1 pl-[38px] text-xs text-gray-500">How we use your data: <PrivacyLink /></p>
  </div>
);

/** Under a Google button, where there is no form to tick */
export const GoogleAgreement = () => (
  <p className="mt-3 text-center text-xs leading-relaxed text-gray-500">
    New here? By continuing with Google you confirm that your details are correct and agree to follow all platform rules. <PrivacyLink />
  </p>
);

export interface Consents {
  declaration: boolean;
  declarationAt?: string;
  promoConsent: boolean;
  promoConsentAt?: string;
}

// Same rule as the server (utils/consent.js): a child can't agree to the use of recordings
const mayAgree = (role: string, dob: string) => {
  const birthday = new Date(dob || NaN);
  if (Number.isNaN(birthday.getTime())) return role !== "Student";
  birthday.setFullYear(birthday.getFullYear() + 18);
  return birthday <= new Date();
};

const day = (iso?: string) =>
  iso ? ` on ${new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}` : "";

const Row = ({ icon, title, tag, control, children }: { icon: ReactNode; title: string; tag: string; control: ReactNode; children: ReactNode }) => (
  <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-orange-50 text-brand-orange [&>svg]:h-5 [&>svg]:w-5">{icon}</div>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <h4 className="font-display font-bold text-gray-800">{title}</h4>
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-gray-500">{tag}</span>
    </div>
    {/* on a phone the words use the full width of the card */}
    <div className="col-span-2 mt-2 @2xl:col-span-1 @2xl:col-start-2 @2xl:mt-0">
      <div className="space-y-1.5 text-sm leading-relaxed text-gray-600">{children}</div>
      <div className="mt-2.5 text-sm">{control}</div>
    </div>
  </div>
);

const Agreed = ({ at }: { at?: string }) => (
  <span className="flex items-center gap-1.5 font-bold text-emerald-600"><CheckCircle2 size={16} /> Agreed{day(at)}</span>
);

/** The profile's section. `saved` is what the server has, `value` is what the form shows. */
const Declarations = ({ value, saved, role, dob, onChange }: {
  value: Consents; saved: Consents; role: string; dob: string; onChange: (change: Partial<Consents>) => void;
}) => {
  const allowed = mayAgree(role, dob);
  return (
    <div className="@container mt-8 rounded-2xl border border-orange-100 bg-paper p-4 md:p-6">
      <h3 className="mb-4 text-lg font-bold text-brand-orange">Declarations</h3>
      <div className="space-y-3">
        <Row
          icon={<ShieldCheck />} title="Your details and our rules" tag="Required"
          control={saved.declaration ? <Agreed at={saved.declarationAt} /> : (
            <label className="-ml-1 flex w-fit cursor-pointer items-center gap-2 font-bold text-gray-700">
              <Tick checked={value.declaration} onChange={(declaration) => onChange({ declaration })} required /> I agree
            </label>
          )}
        >
          <p>{AGREEMENT}</p>
        </Row>

        <Row
          icon={<Video />} title="Using class recordings" tag="Optional"
          control={allowed ? (
            <>
              <label className="-ml-1 flex w-fit cursor-pointer items-center gap-2 font-bold text-gray-700">
                <Tick checked={value.promoConsent} onChange={(promoConsent) => onChange({ promoConsent })} /> Yes, you can use them
              </label>
              {value.promoConsent !== saved.promoConsent
                ? <p className="mt-1 text-xs font-bold text-brand-orange">Press Save Profile to keep this change.</p>
                : saved.promoConsent && <p className="mt-1 text-xs text-gray-500">You said yes{day(saved.promoConsentAt)}. You can change it here any time.</p>}
            </>
          ) : (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium text-gray-500">
              {dob ? "You are under 18, so your parent can agree to this in their own profile." : "Add your date of birth above first. Under 18, a parent agrees to this in their own profile."}
            </p>
          )}
        >
          <p>
            CuTe may use short clips from {role === "Parent" ? "my child's" : "my"} class recordings on its website, social media and ads, to show how our classes work.
          </p>
          <p>Names and faces are always hidden. Voices may still be heard.</p>
        </Row>
      </div>
    </div>
  );
};

export default Declarations;
