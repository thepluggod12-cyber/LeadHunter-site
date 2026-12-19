"use client";

export const plans = [
  { id: "free", name: "Free", price: "$0", searches: "25", features: [{ text: "Basic lead search", available: true }, { text: "Limited AI tools", available: false }] },
  { id: "starter", name: "Starter", price: "$19", searches: "100", features: [{ text: "Contact discovery", available: false }, { text: "AI email generator", available: false }] },
  { id: "pro", name: "Pro", price: "$49", searches: "250", features: [{ text: "AI lead scoring", available: false }, { text: "Buying signals", available: false }, { text: "Outreach campaigns", available: false }] },
  { id: "pro_plus", name: "Pro+", price: "$75", searches: "500", features: [
    { text: "Everything in Pro", available: false },
    { text: "Priority lead discovery", available: false },
    { text: "Advanced AI lead analysis", available: false },
    { text: "Bulk contact enrichment", available: false },
    { text: "Automated daily lead discovery", available: false },
    { text: "Exclusive search filters", available: false },
    { text: "3 team member seats", available: false },
    { text: "Priority customer support", available: false },
  ] },
  { id: "agency", name: "Agency", price: "$99", searches: "750", features: [
    { text: "Everything in Pro+", available: false },
    { text: "Multiple workspaces", available: false },
    { text: "AI sales agent", available: false },
    { text: "CRM integrations", available: false },
    { text: "Team management", available: false },
  ] },
] as const;

export type PlanId = (typeof plans)[number]["id"];

export default function PricingCards({
  onChoose,
  disabled,
  currentFree = false,
  freeActionLabel = "Select Free",
}: {
  onChoose: (plan: PlanId) => void;
  disabled: boolean;
  currentFree?: boolean;
  freeActionLabel?: string;
}) {
  return (
    <div className="pricing-grid">
      {plans.map((plan) => (
        <article className="pricing-card" key={plan.id}>
          <h3>{plan.name}</h3>
          <p className="pricing-price">{plan.price}<span> / mo</span></p>
          <p className="pricing-trial">{plan.id === "free"
            ? "Free plan. No card required."
            : `Eligible accounts: 7 days free, card required. Then ${plan.price} USD/month until canceled. Otherwise charged immediately.`}</p>
          <div className="pricing-divider" />
          <ul>
            <li><span aria-hidden="true">✓</span><strong>{plan.searches} monthly lead searches</strong></li>
            {plan.features.map((feature) => (
              <li key={feature.text}>
                <span aria-hidden="true">✓</span>
                <div>{feature.text}{!feature.available && <small>Coming soon</small>}</div>
              </li>
            ))}
          </ul>
          <button type="button" className="pricing-button" disabled={disabled || (plan.id === "free" && currentFree)} onClick={() => onChoose(plan.id)}>
            {plan.id === "free" && currentFree ? "Current plan" : plan.id === "free" ? freeActionLabel : `Choose ${plan.name}`}
          </button>
        </article>
      ))}
    </div>
  );
}
