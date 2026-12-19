"use client";

import { useEffect, useState } from "react";
import { FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import PricingCards, { plans, type PlanId } from "./pricing-cards";

type Account = { plan: string; subscription_status: string; period_end: string | null };

export default function Billing({ client, unsaved }: { client: SupabaseClient; unsaved: boolean }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await client.from("billing_accounts").select("plan,subscription_status,period_end").maybeSingle();
      if (!active) return;
      if (error) setMessage(`Billing is unavailable: ${error.message}`);
      else { setAccount(data); setLoaded(true); }
    }
    void load();
    return () => { active = false; };
  }, [client]);

  async function open(functionName: "stripe-checkout" | "stripe-portal", plan?: string) {
    if (busy || unsaved) return;
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await client.functions.invoke(functionName, { body: plan ? { plan } : {} });
      if (error) {
        if (error instanceof FunctionsHttpError) {
          const detail = await error.context.json().catch(() => null);
          throw new Error(typeof detail?.error === "string" ? detail.error : "Billing is unavailable.");
        }
        throw error;
      }
      const url = new URL(data?.url);
      if (url.protocol !== "https:" || !["checkout.stripe.com", "billing.stripe.com"].includes(url.hostname)) {
        throw new Error("The billing service returned an invalid redirect.");
      }
      window.location.assign(url.href);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Billing is unavailable. Try again.");
      setBusy(false);
    }
  }

  function choose(plan: PlanId) {
    if (plan === "free") void open("stripe-portal");
    else void open("stripe-checkout", plan);
  }

  return (
    <section className="billing-panel" aria-label="Subscription billing">
      <div className="billing-note">
        <strong>Test mode only</strong>
        <p>Test checkouts only. Features marked coming soon are not available, and these plans are not live.</p>
        <p>Paid plans offer one 7-day free trial per account with a card. After the trial, the selected monthly USD price is charged automatically until canceled. Later subscriptions are charged immediately. Manage cancellation and invoices through the Stripe portal.</p>
        <p>Each completed lead search counts once, even if it returns no results or its response is lost.</p>
        <p>{loaded ? `Last synced plan: ${plans.find((plan) => plan.id === account?.plan)?.name ?? "Free"}${account?.subscription_status && account.subscription_status !== "none" ? ` (${account.subscription_status})` : ""}.` : "Loading billing status..."}</p>
        {account?.period_end && <p>Current billing period ends {new Date(account.period_end).toLocaleDateString()}.</p>}
        {unsaved && <p>Save your workspace changes before opening billing.</p>}
        {message && <p className="auth-message" role="alert">{message}</p>}
      </div>
      <PricingCards onChoose={choose} disabled={!loaded || busy || unsaved} currentFree={loaded && (!account || account.plan === "free")} freeActionLabel="Manage plan" />
      <button className="button button-secondary" disabled={!loaded || !account || busy || unsaved} onClick={() => void open("stripe-portal")}>Manage billing</button>
    </section>
  );
}
