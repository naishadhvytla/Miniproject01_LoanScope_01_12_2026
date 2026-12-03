"""Report insights (PRD §5.3): score band, factor cards and an improvement plan.

Everything here is computed deterministically from derived features, so the
facts are always right. An optional LLM summary rephrases those facts; it
never adds new ones.
"""

from app.llm.provider import LlmProvider

Feature = float | int | bool | None


def score_band(score: int | None) -> str:
    if score is None:
        return "no_score"
    if score < 600:
        return "poor"
    if score < 650:
        return "fair"
    if score < 750:
        return "good"
    return "excellent"


def _inr(amount: float) -> str:
    n = int(round(amount))
    s = str(abs(n))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        s = ",".join(parts) + "," + tail
    return ("-" if n < 0 else "") + "₹" + s


def factor_cards(f: dict[str, Feature]) -> list[dict]:
    cards: list[dict] = []

    late12 = int(f.get("dpd_30_plus_12m") or 0)
    late24 = int(f.get("dpd_30_plus_24m") or 0)
    max24 = int(f.get("max_dpd_24m") or 0)
    if late24 == 0:
        status, text = (
            "good",
            "No payment was 30 or more days late in the last 2 years. This is the biggest factor in your score.",
        )
    elif late12 == 0:
        status, text = (
            "fair",
            f"{late24} late payment(s) in the last 2 years, but none in the last 12 months. Keep it that way.",
        )
    else:
        status, text = (
            "poor",
            f"{late12} payment(s) were 30+ days late in the last 12 months (worst: {max24} days). Lenders weigh recent delays heavily.",
        )
    cards.append(
        {"key": "payment_history", "title": "Payment history", "impact": "high", "status": status, "explanation": text}
    )

    util = f.get("credit_utilisation")
    if util is None:
        cards.append(
            {
                "key": "utilisation",
                "title": "Credit card usage",
                "impact": "high",
                "status": "neutral",
                "explanation": "No open credit card, so card usage does not affect your score right now.",
            }
        )
    else:
        pct = round(float(util) * 100)
        status = "good" if pct <= 30 else ("fair" if pct <= 50 else "poor")
        cards.append(
            {
                "key": "utilisation",
                "title": "Credit card usage",
                "impact": "high",
                "status": status,
                "value": f"{pct}%",
                "explanation": f"You are using {pct}% of your card limits. Below 30% is considered healthy.",
            }
        )

    age = int(f.get("credit_age_months") or 0)
    status = "good" if age >= 60 else ("fair" if age >= 24 else "poor")
    years, months = divmod(age, 12)
    age_label = f"{years} yr {months} mo" if years else f"{months} months"
    cards.append(
        {
            "key": "credit_age",
            "title": "Credit age",
            "impact": "medium",
            "status": status,
            "value": age_label,
            "explanation": f"Your oldest account is {age_label} old. A longer history gives lenders more to go on.",
        }
    )

    secured = int(f.get("secured_accounts") or 0)
    unsecured = int(f.get("unsecured_accounts") or 0)
    status = "good" if secured and unsecured else ("fair" if secured + unsecured else "poor")
    cards.append(
        {
            "key": "credit_mix",
            "title": "Credit mix",
            "impact": "low",
            "status": status,
            "value": f"{secured} secured, {unsecured} unsecured",
            "explanation": "A mix of secured loans (home, vehicle, gold) and unsecured credit shows you can handle different kinds of credit.",
        }
    )

    enq6 = int(f.get("enquiries_6m") or 0)
    status = "good" if enq6 <= 1 else ("fair" if enq6 <= 3 else "poor")
    cards.append(
        {
            "key": "enquiries",
            "title": "Recent applications",
            "impact": "medium",
            "status": status,
            "value": f"{enq6} in 6 months",
            "explanation": f"{enq6} lender enquiries in the last 6 months. Many applications in a short time can lower your score.",
        }
    )
    return cards


def improvement_plan(f: dict[str, Feature]) -> list[dict]:
    """Prioritised actions with an indicative score effect (most impact first)."""
    actions: list[dict] = []
    overdue = float(f.get("total_overdue") or 0)
    if overdue > 0:
        actions.append(
            {
                "priority": 1,
                "action": f"Clear the {_inr(overdue)} that is overdue now",
                "why": "Overdue amounts are reported every month until paid and keep pulling your score down.",
                "estimated_effect": "Stops further damage; +20 to +40 points over 3–6 months",
            }
        )
    if f.get("recent_delinquency"):
        actions.append(
            {
                "priority": 2,
                "action": "Set up auto-debit for every EMI and card bill",
                "why": "A recent late payment hurts most. Six clean months in a row starts the recovery.",
                "estimated_effect": "+15 to +30 points over 6 months",
            }
        )
    util = f.get("credit_utilisation")
    if util is not None and float(util) > 0.3:
        pct = round(float(util) * 100)
        actions.append(
            {
                "priority": 3,
                "action": f"Bring card usage from {pct}% to below 30%",
                "why": "Pay down card balances before the statement date, or ask for a higher limit.",
                "estimated_effect": "+20 to +40 points within 1–2 billing cycles",
            }
        )
    if int(f.get("settled_count") or 0) or int(f.get("written_off_count") or 0):
        actions.append(
            {
                "priority": 4,
                "action": "Close settled or written-off accounts fully",
                "why": "Pay the remaining amount and ask the lender to report the account as closed. 'Settled' stays visible to new lenders.",
                "estimated_effect": "Improves approval chances more than the score itself",
            }
        )
    if int(f.get("enquiries_6m") or 0) >= 3:
        actions.append(
            {
                "priority": 5,
                "action": "Pause new loan or card applications for 6 months",
                "why": "Each application adds an enquiry. Use LoanScope to check eligibility first instead.",
                "estimated_effect": "+5 to +15 points as enquiries age",
            }
        )
    if f.get("thin_file"):
        actions.append(
            {
                "priority": 6,
                "action": "Build a credit history with a small secured card or loan",
                "why": "With little or no history there is nothing for lenders to score. Pay it in full every month.",
                "estimated_effect": "A score usually appears after 6 months of activity",
            }
        )
    if int(f.get("credit_age_months") or 0) >= 12 and not f.get("thin_file"):
        actions.append(
            {
                "priority": 7,
                "action": "Keep your oldest credit card open",
                "why": "Closing old accounts shortens your credit history.",
                "estimated_effect": "Protects your score",
            }
        )
    for i, a in enumerate(sorted(actions, key=lambda a: a["priority"]), 1):
        a["priority"] = i
    return sorted(actions, key=lambda a: a["priority"])


def build_insights(features: dict[str, Feature], llm: LlmProvider | None = None) -> dict:
    cards = factor_cards(features)
    plan = improvement_plan(features)
    insights = {
        "score_band": score_band(features.get("credit_score")),  # type: ignore[arg-type]
        "factors": cards,
        "improvement_plan": plan,
        "summary": None,
        "summary_source": None,
    }
    if llm is not None:
        facts = "\n".join(
            [f"- {c['title']}: {c['explanation']}" for c in cards] + [f"- Suggested: {a['action']}" for a in plan[:3]]
        )
        summary = llm.write_summary(facts)
        if summary:
            insights["summary"], insights["summary_source"] = summary, "ai"
    return insights
