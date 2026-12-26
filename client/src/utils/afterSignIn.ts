// Where to go after signing in: back to the page that asked for it (a shared syllabus, for
// example). ProtectedRoute in App.tsx and Signup.tsx use the same sessionStorage key.
const KEY = "redirectPath";

export const comeBackHere = () => sessionStorage.setItem(KEY, window.location.pathname);

// The dashboard is not remembered: signing in opens the home page, as always
export const returnPath = () => {
  const path = sessionStorage.getItem(KEY);
  return path && !path.startsWith("/dashboard") ? path : "/";
};

export const takeReturnPath = () => {
  const path = returnPath();
  sessionStorage.removeItem(KEY);
  return path;
};
