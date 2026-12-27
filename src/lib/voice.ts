export interface SpeechAlternativeLike {
  transcript: string;
  confidence?: number;
}

const FOOD_VOCAB_REGEX =
  /\b(paneer|biryani|dosa|idli|masala|tikka|naan|roti|chole|bhature|pav|bhaji|chaat|pulao|dal|makhani|tandoori|veg|jain|nonveg|non-veg|egg|spicy|mild|teekha|chatpata|peanuts?|dairy|gluten|shellfish|order|cart|rupees|under|within|minutes?|thali|paratha|curry|momos?|gulab|jamun|rasmalai|lassi|chai|bhejo|chahiye|karo|bhai)\b/i;

/**
 * Normalizes Genie markdown, currency symbols, and internal database IDs into
 * clean natural phrasing before passing to browser text-to-speech.
 */
export function prepareSpeechText(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\((?:R\d{3}|D\d{4}|CONF_[A-Z0-9]+|ORD_[A-Z0-9]+|GRP_[A-Z0-9]+)\)/gi, "")
    .replace(/\b(?:CONF|ORD|GRP)_[A-Z0-9]{6,}\b/gi, "")
    .replace(/₹\s*(\d[\d,]*)(?:\.\d+)?/g, (_m, num: string) => `${num.replace(/,/g, "")} rupees`)
    .replace(/[*`#_~>]+/g, " ")
    .replace(/\s*[•·]\s*/g, ", ")
    .replace(/\n+/g, ". ")
    .replace(/\s+,/g, ",")
    .replace(/\s{2,}/g, " ")
    .replace(/[,;:\s]+$/g, "")
    .trim();
}

function scoreVoice(voice: SpeechSynthesisVoice): number {
  const name = voice.name || "";
  const lang = (voice.lang || "").toLowerCase();
  let score = 0;

  if (/natural|neural|online/i.test(name)) score += 120;
  if (/google/i.test(name)) score += 90;
  if (/enhanced|premium|siri|ava|samantha|neerja|prabhat|aria|jenny|isha|rishi|heera|ravi/i.test(name)) {
    score += 50;
  }
  if (/neerja|prabhat|aria|jenny|ava|samantha|google uk english female|google us english/i.test(name)) {
    score += 35;
  }
  if (/david|zira|mark|desktop|espeak/i.test(name)) {
    score -= 60;
  }

  if (lang === "en-in" || lang === "en_in") score += 45;
  else if (lang.startsWith("en-")) score += 25;
  else if (lang === "hi-in" && /google/i.test(name)) score += 18;
  else if (!lang.startsWith("en")) score -= 80;

  if (!voice.localService) score += 15;
  return score;
}

/**
 * Ranks available SpeechSynthesis voices so modern Neural / Natural / Google voices
 * are preferred over legacy offline desktop voices.
 */
export function rankModernVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  return [...voices]
    .filter((v) => /^(en|hi-in)/i.test(v.lang || ""))
    .sort((a, b) => scoreVoice(b) - scoreVoice(a));
}

export function pickModernVoice(
  voices: SpeechSynthesisVoice[],
  preferredName?: string
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  if (preferredName && preferredName !== "auto") {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }
  const ranked = rankModernVoices(voices);
  return ranked[0] ?? voices[0] ?? null;
}

/**
 * Chooses the clearest Web Speech alternative, favoring alternatives that match
 * Indian food / Hinglish vocabulary when confidence is close.
 */
export function pickBestSpeechAlternative(alts: SpeechAlternativeLike[]): string {
  if (!alts.length) return "";
  const cleaned = alts
    .map((a) => ({ text: (a.transcript || "").trim(), conf: a.confidence ?? 0.5 }))
    .filter((a) => a.text.length > 0);
  if (!cleaned.length) return "";
  const globalFoodRegex = new RegExp(FOOD_VOCAB_REGEX.source, "gi");
  const topConf = cleaned[0].conf;
  const best = cleaned
    .filter((a) => a.conf >= topConf - 0.2)
    .map((a) => ({
      ...a,
      hits: (a.text.match(globalFoodRegex) ?? []).length,
    }))
    .sort((a, b) => b.hits - a.hits || b.conf - a.conf)[0];
  return (best ?? cleaned[0]).text;
}

/**
 * Merges a finalized or newly recognized speech segment onto existing text while
 * stripping boundary duplicate words caused by speech engine restarts.
 */
export function dedupeOverlapTranscript(existing: string, incoming: string): string {
  const prev = existing.trim();
  const next = incoming.trim();
  if (!prev) return next;
  if (!next) return prev;

  const prevWords = prev.split(/\s+/);
  const nextWords = next.split(/\s+/);
  const maxOverlap = Math.min(6, prevWords.length, nextWords.length);

  for (let overlap = maxOverlap; overlap >= 1; overlap--) {
    const tail = prevWords.slice(-overlap).map((w) => w.toLowerCase()).join(" ");
    const head = nextWords.slice(0, overlap).map((w) => w.toLowerCase()).join(" ");
    if (tail === head) {
      const rest = nextWords.slice(overlap).join(" ");
      return rest ? `${prev} ${rest}` : prev;
    }
  }
  return `${prev} ${next}`;
}
