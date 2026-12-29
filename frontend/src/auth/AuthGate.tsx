import { ReactNode, createContext, useContext, useEffect, useState } from "react";
import { ApiError, SIGNED_OUT, User, getMe, logOut } from "../api/client";
import { message } from "../lib/format";
import { ErrorMessage, Loading } from "../ui/Status";
import { LoginPage } from "./LoginPage";

type Auth = { user: User; signOut: () => Promise<void> };

const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) {
    throw new Error("useAuth must be used inside AuthGate");
  }
  return auth;
}

/** Shows the app to a signed-in user, and the sign-in form to everyone else. */
export function AuthGate({ children }: { children: ReactNode }) {
  // undefined while asking, null when signed out.
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    getMe()
      .then((body) => !cancelled && setUser(body))
      .catch((cause) => {
        if (cancelled) {
          return;
        }
        if (cause instanceof ApiError && cause.status === 401) {
          setUser(null);
        } else {
          setError(message(cause, "Could not check who is signed in"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // The session can end while the app is open.
  useEffect(() => {
    const onSignedOut = () => setUser(null);
    window.addEventListener(SIGNED_OUT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT, onSignedOut);
  }, []);

  if (error) {
    return <ErrorMessage onRetry={() => setAttempt((current) => current + 1)}>{error}</ErrorMessage>;
  }
  if (user === undefined) {
    return <Loading>Loading…</Loading>;
  }
  if (user === null) {
    return <LoginPage onSignedIn={setUser} />;
  }

  async function signOut() {
    await logOut();
    // A full load, so that nothing of this user's stays in memory.
    window.location.assign("/");
  }

  return <AuthContext.Provider value={{ user, signOut }}>{children}</AuthContext.Provider>;
}
