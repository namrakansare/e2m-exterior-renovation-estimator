import { FormEvent, useState } from "react";
import { User, logIn, signUp } from "../api/client";
import { message } from "../lib/format";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { ErrorMessage } from "../ui/Status";
import "./auth.css";

export function LoginPage({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await (creating ? signUp : logIn)({ email, password }));
    } catch (cause) {
      setError(message(cause, creating ? "Could not create the account" : "Could not sign in"));
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <p className="eyebrow">Exterior renovation</p>
      <Panel>
        <h1>{creating ? "Create account" : "Sign in"}</h1>
        <form className="auth-form" onSubmit={onSubmit}>
          <label>
            Email
            <input
              type="email"
              autoComplete="email"
              autoFocus
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete={creating ? "new-password" : "current-password"}
              required
              minLength={creating ? 8 : undefined}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {creating && <span className="meta">At least 8 characters.</span>}
          </label>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Please wait…" : creating ? "Create account" : "Sign in"}
          </Button>
        </form>
        <p className="auth-switch">
          {creating ? "Already have an account?" : "New here?"}{" "}
          <button
            type="button"
            className="link"
            onClick={() => {
              setCreating(!creating);
              setError(null);
            }}
          >
            {creating ? "Sign in" : "Create an account"}
          </button>
        </p>
      </Panel>
    </main>
  );
}
