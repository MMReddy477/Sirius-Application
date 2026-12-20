export function signInErrorMessage(error: unknown): string {
  const issue = error && typeof error === "object" ? error as { code?: string; status?: number; message?: string } : {};
  if (issue.code === "invalid_credentials" || issue.message === "Invalid login credentials") return "Incorrect email or password. Please try again.";
  if (issue.status === 429 || issue.code?.includes("rate_limit")) return "Too many sign-in attempts. Please wait a few minutes and try again.";
  if (issue.code === "email_not_confirmed") return "Confirm your email address before signing in.";
  if (issue.status && issue.status >= 500) return "Sign-in is temporarily unavailable. Please try again shortly.";
  if (issue.message && /fetch|network|connection/i.test(issue.message)) return "Unable to connect. Check your internet connection and try again.";
  return "Sign in could not be completed. Please try again.";
}
