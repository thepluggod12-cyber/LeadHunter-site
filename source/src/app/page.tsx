"use client";

import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { type FormEvent, useEffect, useState } from "react";
import Workspace from "./workspace";
import PricingCards, { type PlanId } from "./pricing-cards";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

function isPublicKey(key: string) {
  if (key.startsWith("sb_publishable_")) return true;
  try {
    const payload = JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.role === "anon";
  } catch {
    return false;
  }
}

export default function Home() {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [submitting, setSubmitting] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<PlanId | null>(null);

  useEffect(() => {
    if (!supabaseUrl || !supabaseKey || !isPublicKey(supabaseKey)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMessage("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and a publishable or legacy anon key, then rebuild the app. Never use a secret or service-role key.");
      setLoading(false);
      return;
    }

    let active = true;
    let supabase: SupabaseClient;
    try {
      supabase = createClient(supabaseUrl, supabaseKey);
    } catch {
      setMessage("The Supabase configuration is invalid. Check the URL and publishable key, then rebuild.");
      setLoading(false);
      return;
    }
    setClient(supabase);
    const { data: subscription } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (active) {
        setSession(nextSession);
        if (event === "SIGNED_OUT") {
          setPassword("");
          setEmail("");
          setMode("login");
          setMessage("");
          setSelectedPlan(null);
        }
        setLoading(false);
      }
    });
    void supabase.auth.getSession().then(({ error }) => {
      if (active && error) {
        setMessage(`Could not restore your session: ${error.message}`);
        setLoading(false);
      }
    });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    setSubmitting(true);
    setMessage("");
    try {
      if (mode === "signup") {
        const { data, error } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: `${window.location.origin}${basePath}/` },
        });
        if (error) throw error;
        if (!data.session) setMessage("Check your email for a confirmation link, then sign in.");
      } else {
        const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authentication failed. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function signOut() {
    if (!client) return;
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) throw error;
  }

  function choosePlan(plan: PlanId) {
    setSelectedPlan(plan);
    setMode("signup");
    setMessage(plan === "free" ? "Create an account to start on Free." : "Create an account, then open Billing to choose your test plan.");
    document.getElementById("auth-title")?.scrollIntoView({ behavior: "smooth" });
  }

  if (loading) return <main className="profile-shell"><p className="profile-loading">Loading your account...</p></main>;
  if (session && client) return <Workspace key={session.user.id} client={client} userId={session.user.id} email={session.user.email ?? "Your account"} onSignOut={signOut} initialView={selectedPlan && selectedPlan !== "free" ? "Billing" : "Prospects"} />;

  return (
    <main className="profile-shell">
      <section className="profile-card" aria-labelledby="auth-title">
        <div className="profile-heading">
          <h1 id="auth-title">LeadHunter</h1>
          <p>Sign in to your private workspace.</p>
        </div>
        {message && <p className="auth-message" role="alert">{message}</p>}
        {client && <form className="profile-form" onSubmit={submit}>
          <label className="form-field"><span>Email</span><input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label className="form-field"><span>Password</span><input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} required /></label>
          <button className="button button-primary auth-submit" disabled={submitting} type="submit">{submitting ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}</button>
          <button className="button button-secondary auth-submit" type="button" onClick={() => { setMessage(""); setMode(mode === "login" ? "signup" : "login"); }}>{mode === "login" ? "Create an account" : "Already have an account? Sign in"}</button>
        </form>}
      </section>
      <section className="public-pricing" aria-labelledby="pricing-title">
        <h2 id="pricing-title">Choose your plan</h2>
        <p>Plans are not live yet. Features marked coming soon are not available.</p>
        <PricingCards onChoose={choosePlan} disabled={!client} />
      </section>
    </main>
  );
}
