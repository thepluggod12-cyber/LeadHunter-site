"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { type FormEvent, useState } from "react";

export default function AccountSettings({ client, email, onClose }: {
  client: SupabaseClient;
  email: string;
  onClose: () => void;
}) {
  const [newEmail, setNewEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [nonce, setNonce] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function changeEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextEmail = newEmail.trim();
    if (nextEmail.toLowerCase() === email.toLowerCase()) {
      setMessage("Enter an email address different from your current address.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
      const { data, error } = await client.auth.updateUser(
        { email: nextEmail },
        { emailRedirectTo: `${window.location.origin}${basePath}/` },
      );
      if (error) throw error;
      setNewEmail("");
      setMessage(data.user?.email?.toLowerCase() === nextEmail.toLowerCase()
        ? "Your account email was updated."
        : "Email change requested. Check both your current and new email addresses for confirmation links. Your email stays unchanged until any required confirmations are complete.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update your email. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirmPassword) {
      setMessage("Passwords do not match.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await client.auth.updateUser({
        password,
        ...(currentPassword ? { current_password: currentPassword } : {}),
        ...(nonce.trim() ? { nonce: nonce.trim() } : {}),
      });
      if (error) throw error;
      setCurrentPassword("");
      setPassword("");
      setConfirmPassword("");
      setNonce("");
      setMessage("Your password was updated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update your password. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function sendVerificationCode() {
    setBusy(true);
    setMessage("");
    try {
      const { error } = await client.auth.reauthenticate();
      if (error) throw error;
      setMessage("If a verification code is required, check your confirmed email or phone.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not send a verification code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="profile-shell">
      <section className="profile-card" aria-labelledby="account-settings-title">
        <div className="profile-heading">
          <h1 id="account-settings-title">Account settings</h1>
          <p>Signed in as {email}</p>
        </div>
        {message && <p className="auth-message" role="status">{message}</p>}
        <form className="profile-form" onSubmit={changeEmail}>
          <label className="form-field"><span>New email</span><input id="account-email" type="email" autoComplete="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} required /></label>
          <button className="button button-primary auth-submit" disabled={busy} type="submit">Change email</button>
        </form>
        <hr />
        <form className="profile-form" onSubmit={changePassword}>
          <label className="form-field"><span>Current password (if required)</span><input id="account-current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
          <label className="form-field"><span>New password</span><input id="account-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} required /></label>
          <label className="form-field"><span>Confirm new password</span><input id="account-password-confirm" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={6} required /></label>
          <p>Some accounts require a verification code to change their password.</p>
          <button className="button button-secondary auth-submit" disabled={busy} type="button" onClick={() => void sendVerificationCode()}>Send verification code</button>
          <label className="form-field"><span>Verification code (if required)</span><input id="account-verification-code" type="text" inputMode="numeric" autoComplete="one-time-code" value={nonce} onChange={(event) => setNonce(event.target.value)} /></label>
          <button className="button button-primary auth-submit" disabled={busy} type="submit">Change password</button>
        </form>
        <button className="button button-secondary auth-submit" disabled={busy} onClick={onClose}>Back to workspace</button>
      </section>
    </main>
  );
}
