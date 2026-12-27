// Transliterates Devanagari (Hindi) script to readable Romanized Hinglish
// so voice transcripts never appear in Devanagari when Hinglish is desired.

const INDEPENDENT_VOWELS: Record<string, string> = {
  "\u0905": "a",
  "\u0906": "aa",
  "\u0907": "i",
  "\u0908": "ee",
  "\u0909": "u",
  "\u090A": "oo",
  "\u090B": "ri",
  "\u090F": "e",
  "\u0910": "ai",
  "\u0913": "o",
  "\u0914": "au",
  "\u0911": "o",
  "\u090D": "e",
};

const MATRAS: Record<string, string> = {
  "\u093E": "a",
  "\u093F": "i",
  "\u0940": "ee",
  "\u0941": "u",
  "\u0942": "oo",
  "\u0943": "ri",
  "\u0947": "e",
  "\u0948": "ai",
  "\u094B": "o",
  "\u094C": "au",
  "\u0949": "o",
  "\u0945": "e",
};

const CONSONANTS: Record<string, string> = {
  "\u0915": "k",
  "\u0916": "kh",
  "\u0917": "g",
  "\u0918": "gh",
  "\u0919": "ng",
  "\u091A": "ch",
  "\u091B": "chh",
  "\u091C": "j",
  "\u091D": "jh",
  "\u091E": "ny",
  "\u091F": "t",
  "\u0920": "th",
  "\u0921": "d",
  "\u0922": "dh",
  "\u0923": "n",
  "\u0924": "t",
  "\u0925": "th",
  "\u0926": "d",
  "\u0927": "dh",
  "\u0928": "n",
  "\u092A": "p",
  "\u092B": "ph",
  "\u092C": "b",
  "\u092D": "bh",
  "\u092E": "m",
  "\u092F": "y",
  "\u0930": "r",
  "\u0932": "l",
  "\u0935": "v",
  "\u0936": "sh",
  "\u0937": "sh",
  "\u0938": "s",
  "\u0939": "h",
  // Nukta consonants
  "\u0958": "q",
  "\u0959": "kh",
  "\u095A": "gh",
  "\u095B": "z",
  "\u095C": "r",
  "\u095D": "rh",
  "\u095E": "f",
};

const DEVANAGARI_DIGITS: Record<string, string> = {
  "\u0966": "0",
  "\u0967": "1",
  "\u0968": "2",
  "\u0969": "3",
  "\u096A": "4",
  "\u096B": "5",
  "\u096C": "6",
  "\u096D": "7",
  "\u096E": "8",
  "\u096F": "9",
};

const HALANT = "\u094D";
const NUKTA = "\u093C";
const ANUSVARA = "\u0902";
const CHANDRABINDU = "\u0901";
const VISARGA = "\u0903";

export function toRomanHinglish(input: string): string {
  if (!/[\u0900-\u097F]/.test(input)) {
    return input;
  }

  let out = "";
  const chars = Array.from(input);

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (DEVANAGARI_DIGITS[ch]) {
      out += DEVANAGARI_DIGITS[ch];
      continue;
    }

    if (INDEPENDENT_VOWELS[ch]) {
      out += INDEPENDENT_VOWELS[ch];
      continue;
    }

    if (CONSONANTS[ch]) {
      let base = CONSONANTS[ch];
      if (next === NUKTA) {
        if (ch === "\u091C") base = "z";
        else if (ch === "\u092B") base = "f";
        else if (ch === "\u0921") base = "r";
        else if (ch === "\u0922") base = "rh";
        i++;
      }

      const afterNukta = chars[i + 1];
      if (afterNukta === HALANT) {
        out += base;
        i++;
      } else if (afterNukta && MATRAS[afterNukta]) {
        out += base + MATRAS[afterNukta];
        i++;
      } else {
        // Omit inherent 'a' at word-final position for natural Hinglish pronunciation
        const nextChar = chars[i + 1];
        const isWordEnd = !nextChar || /[\s.,!?;:\-–—/|]/.test(nextChar);
        out += isWordEnd ? base : base + "a";
      }
      continue;
    }

    if (ch === ANUSVARA || ch === CHANDRABINDU) {
      out += "n";
      continue;
    }
    if (ch === VISARGA) {
      out += "h";
      continue;
    }
    if (ch === "\u0964") {
      out += ".";
      continue;
    }
    if (MATRAS[ch] || ch === HALANT || ch === NUKTA) {
      continue;
    }

    out += ch;
  }

  return out.replace(/\s{2,}/g, " ").trim();
}
