// Two declarations, both shown in the person's profile (client components/Declarations.tsx):
//  declaration   compulsory, agreed once when the account is made
//  promoConsent  optional, CuTe may use clips of their class recordings with names and faces hidden
const ADULT_AGE = 18;

const isAdult = (dob, now = new Date()) => {
  const birthday = new Date(dob);
  birthday.setFullYear(birthday.getFullYear() + ADULT_AGE);
  return birthday <= now;
};

// A child can't agree to the use of recordings: the parent does it in their own profile.
// The client has the same rule.
const canGivePromoConsent = ({ role, dob }) =>
  dob && !Number.isNaN(new Date(dob).getTime()) ? isAdult(dob) : role !== "Student";

// Also seen by people whose page is older than this rule, so it says how to get the tick
const DECLARATION_NEEDED = "Please tick the declaration to create your account. If you can't see it, reload the page.";

// For a new account
const agreedNow = () => ({ declaration: true, declarationAt: new Date() });

// From the profile form. The compulsory one can be agreed to here by older accounts, never undone.
const applyConsents = (user, { declaration, promoConsent }) => {
  if (declaration === true && !user.declaration) Object.assign(user, agreedNow());
  if (typeof promoConsent === "boolean") {
    const agreed = promoConsent && canGivePromoConsent(user);
    if (agreed !== user.promoConsent) {
      user.promoConsent = agreed;
      user.promoConsentAt = new Date();
    }
  }
};

module.exports = { DECLARATION_NEEDED, agreedNow, applyConsents, canGivePromoConsent };
