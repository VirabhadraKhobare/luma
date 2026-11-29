import { useState } from "react";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import type { AuthMode } from "../types";

type RegisterPayload = {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
};
type LoginPayload = { email: string; password: string };
export type AuthPayload = RegisterPayload & Partial<LoginPayload>;

export type AuthResult = "registered" | "signed-in";

export function AuthScreen({
  mode,
  onModeChange,
  onGoogle,
  onSubmit,
  onBack,
}: {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onGoogle: () => void;
  onSubmit: (payload: AuthPayload) => Promise<AuthResult>;
  onBack: () => void;
}) {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ username: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submit = async () => {
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const result = await onSubmit({
        username: username.trim(),
        email: email.trim(),
        password,
        confirmPassword,
      });
      if (result === "registered") {
        setSuccess({ username: username.trim() });
        setUsername("");
        setEmail("");
        setPassword("");
        setConfirmPassword("");
      }
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Authentication failed",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const title =
    mode === "signup"
      ? "Start thinking with Luma."
      : mode === "login"
        ? "Welcome back."
        : "Find your way back.";
  const subtitle =
    mode === "signup"
      ? "Create your account with a username, email and password."
      : mode === "login"
        ? "Sign in with your email and password to open your workspace."
        : "Enter your email and we will send a reset link.";

  if (success) {
    return (
      <div className="auth-screen">
        <div className="auth-art">
          <button className="auth-back" onClick={onBack}>
            <Icon name="arrow-left" size={16} /> Back to home
          </button>
          <div className="auth-art-copy">
            <Logo />
            <h1>
              Ideas become
              <br />
              <em>momentum.</em>
            </h1>
            <p>
              “The best thinking partner I have ever had — and it never gets
              tired of my questions.”
            </p>
            <span className="quote-author">Maya Chen · Product lead</span>
          </div>
          <span className="auth-art-foot">© 2024 Luma, Inc.</span>
        </div>
        <main className="auth-form-wrap">
          <div className="auth-form">
            <Logo compact />
            <div className="auth-success" role="status">
              <span className="auth-success-icon">
                <CheckCircle2 size={34} />
              </span>
              <h2>Account created successfully</h2>
              <p>
                Welcome aboard, <strong>{success.username}</strong>. Your
                account is verified and ready. For your security, please sign in
                with your email and password to open your dashboard.
              </p>
            </div>
            <button
              className="primary-button full"
              onClick={() => {
                setSuccess(null);
                onModeChange("login");
              }}
            >
              Continue to sign in <ArrowRight size={16} />
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="auth-screen">
      <div className="auth-art">
        <button className="auth-back" onClick={onBack}>
          <Icon name="arrow-left" size={16} /> Back to home
        </button>
        <div className="auth-art-copy">
          <Logo />
          <h1>
            Ideas become
            <br />
            <em>momentum.</em>
          </h1>
          <p>
            “The best thinking partner I have ever had — and it never gets tired
            of my questions.”
          </p>
          <span className="quote-author">Maya Chen · Product lead</span>
        </div>
        <span className="auth-art-foot">© 2024 Luma, Inc.</span>
      </div>
      <main className="auth-form-wrap">
        <div className="auth-form">
          <Logo compact />
          <h2>{title}</h2>
          <p className="auth-subtitle">{subtitle}</p>
          {error && (
            <div className="intelligence-error" role="alert">
              <Icon name="x" size={15} />
              {error}
            </div>
          )}
          {mode !== "recovery" && (
            <button
              className="social-button"
              onClick={onGoogle}
              disabled={isSubmitting}
            >
              <span className="google-g">G</span> Continue with Google
            </button>
          )}
          {mode !== "recovery" && (
            <div className="or-divider">
              <span>or</span>
            </div>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {mode === "signup" && (
              <label>
                Username
                <input
                  type="text"
                  placeholder="e.g. alex.rivera"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  minLength={3}
                  maxLength={40}
                  pattern="[A-Za-z0-9._\-]+"
                  title="3–40 characters: letters, numbers, dots, dashes or underscores"
                  autoComplete="username"
                  required
                  disabled={isSubmitting}
                />
              </label>
            )}
            <label>
              Email address
              <input
                type="email"
                placeholder="you@company.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
                disabled={isSubmitting}
              />
            </label>
            {mode !== "recovery" && (
              <label>
                Password
                <input
                  type="password"
                  placeholder={
                    mode === "signup"
                      ? "At least 12 characters"
                      : "Your password"
                  }
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  minLength={12}
                  autoComplete={
                    mode === "signup" ? "new-password" : "current-password"
                  }
                  required
                  disabled={isSubmitting}
                />
              </label>
            )}
            {mode === "signup" && (
              <label>
                Confirm password
                <input
                  type="password"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  minLength={12}
                  autoComplete="new-password"
                  required
                  disabled={isSubmitting}
                />
              </label>
            )}
            {mode === "login" && (
              <div className="form-meta">
                <label className="check-label">
                  <input type="checkbox" disabled={isSubmitting} /> Remember me
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    onModeChange("recovery");
                  }}
                  disabled={isSubmitting}
                >
                  Forgot password?
                </button>
              </div>
            )}
            <button
              className="primary-button full"
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting
                ? "Please wait…"
                : mode === "signup"
                  ? "Create your account"
                  : mode === "login"
                    ? "Sign in"
                    : "Send reset link"}{" "}
              {!isSubmitting && <ArrowRight size={16} />}
            </button>
          </form>
          {mode === "recovery" ? (
            <p className="auth-switch">
              Remembered it?{" "}
              <button
                onClick={() => onModeChange("login")}
                disabled={isSubmitting}
              >
                Back to sign in
              </button>
            </p>
          ) : (
            <p className="auth-switch">
              {mode === "signup"
                ? "Already have an account? "
                : "New to Luma? "}
              <button
                onClick={() => {
                  setError(null);
                  onModeChange(mode === "signup" ? "login" : "signup");
                }}
                disabled={isSubmitting}
              >
                {mode === "signup" ? "Sign in" : "Create one"}
              </button>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
