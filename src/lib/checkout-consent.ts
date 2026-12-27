export type CheckoutPreview = { confirmation_id: string; total: number; requires_high_value_confirm: boolean };

// Accept affirmative messages only, not arbitrary text containing "yes".
export function isExplicitCheckoutConsent(message: string, preview?: CheckoutPreview): boolean {
  const text = message.trim().toLowerCase().replace(/[!.]+$/, "").replace(/,/g, "").replace(/\s+/g, " ");
  const basic = /^(?:(?:yes|yeah|yep|haan|ha|ok|okay|sure)(?: please)?(?: (?:confirm(?: the order)?|place (?:it|(?:the |my )?order)|order kar do|go ahead(?: and place (?:the |my )?order)?|proceed))?|confirm(?: the order)?|go ahead|place (?:it|(?:the |my )?order)|order it|order kar do)$/;
  if (preview?.requires_high_value_confirm) {
    const amount = String(preview.total);
    return text === `yes confirm ₹${amount}` || text === `yes confirm ${amount}` ||
      text === `confirm ₹${amount}` || text === `confirm ${amount}` ||
      /^(?:yes )?(?:i )?confirm (?:placing )?(?:this |the )?high[- ]value(?: order)?(?: above ₹?2000)?$/.test(text);
  }
  return basic.test(text);
}

export function isExplicitCancelIntent(message: string): boolean {
  const text = message.trim().toLowerCase();
  if (/\b(?:not|never|don't|do not|should|how|can i)\b/.test(text)) return false;
  return /^(?:(?:please|yes)\s+)?(?:cancel\b|i (?:want to|would like to) cancel\b)|\border cancel kar do\b/.test(text);
}

export function getCheckoutPreview(data: unknown): CheckoutPreview | undefined {
  if (!data || typeof data !== "object") return;
  const p = data as Partial<CheckoutPreview>;
  if (typeof p.confirmation_id === "string" && typeof p.total === "number" && Number.isFinite(p.total) && typeof p.requires_high_value_confirm === "boolean") {
    return { confirmation_id: p.confirmation_id, total: p.total, requires_high_value_confirm: p.requires_high_value_confirm };
  }
}
