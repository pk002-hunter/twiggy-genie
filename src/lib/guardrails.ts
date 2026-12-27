export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

const ALLERGEN_ALIASES: Record<string, string[]> = {
  peanut: ["peanut", "peanuts", "groundnut", "groundnuts"],
  tree_nut: ["tree_nut", "tree_nuts", "treenut", "nut", "nuts", "almond", "cashew", "walnut", "pistachio"],
  dairy: ["dairy", "milk", "cheese", "paneer", "butter", "ghee", "cream", "curd", "yogurt"],
  gluten: ["gluten", "wheat", "maida", "bread", "roti", "naan"],
  soy: ["soy", "soya", "soybean", "tofu", "soy sauce"],
  egg: ["egg", "eggs"],
  shellfish: ["shellfish", "prawn", "prawns", "shrimp", "crab", "lobster"],
};

export function normalizeDiet(diet?: string | null): DietType {
  const v = (diet ?? "veg").trim().toLowerCase();
  if (v === "jain") return "jain";
  if (v === "egg" || v === "eggetarian") return "eggetarian";
  if (v === "nonveg" || v === "non-veg" || v === "non_veg") return "nonveg";
  return "veg";
}

export function normalizeAllergenToken(allergen: string): string {
  const clean = allergen.trim().toLowerCase().replace(/[\s-]+/g, "_");
  for (const [canonical, aliases] of Object.entries(ALLERGEN_ALIASES)) {
    if (canonical === clean || aliases.includes(clean) || aliases.includes(allergen.trim().toLowerCase())) {
      return canonical;
    }
  }
  return clean;
}

export function parseAllergens(raw: string | string[] | null | undefined): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((a) => normalizeAllergenToken(String(a))).filter(Boolean)));
  }
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return Array.from(new Set(parsed.map((a) => normalizeAllergenToken(String(a))).filter(Boolean)));
    }
  } catch {
    // fallback for semicolon/comma strings
  }
  return Array.from(
    new Set(
      raw
        .split(/[;,]/)
        .map((s) => normalizeAllergenToken(s))
        .filter(Boolean)
    )
  );
}

export interface DishGuardrailInput {
  id: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
}

export interface UserGuardrailProfile {
  diet: DietType;
  allergens: string[];
}

export interface GuardrailCheckResult {
  allowed: boolean;
  code?: "DIET_VIOLATION" | "ALLERGEN_VIOLATION";
  reason?: string;
}

export function checkDishDiet(dish: DishGuardrailInput, diet: DietType): GuardrailCheckResult {
  const vegType = dish.vegType.toLowerCase();
  if (diet === "jain") {
    if (vegType !== "veg" || !dish.jainFriendly) {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `"${dish.name}" (${dish.id}) is not Jain-friendly (vegType=${vegType}, jainFriendly=${dish.jainFriendly}).`,
      };
    }
  } else if (diet === "veg") {
    if (vegType !== "veg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `"${dish.name}" (${dish.id}) is ${vegType}, which breaks your vegetarian diet.`,
      };
    }
  } else if (diet === "eggetarian") {
    if (vegType !== "veg" && vegType !== "egg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `"${dish.name}" (${dish.id}) is ${vegType}, which breaks your eggetarian diet.`,
      };
    }
  }
  return { allowed: true };
}

export function checkDishAllergens(
  dish: DishGuardrailInput,
  userAllergens: string[]
): GuardrailCheckResult {
  const normalizedUser = userAllergens.map(normalizeAllergenToken);
  const normalizedDish = dish.allergens.map(normalizeAllergenToken);

  for (const ua of normalizedUser) {
    if (normalizedDish.includes(ua)) {
      return {
        allowed: false,
        code: "ALLERGEN_VIOLATION",
        reason: `"${dish.name}" (${dish.id}) contains allergen "${ua}", which is in your restricted allergen list.`,
      };
    }
    // Safety net for dish names when vegType/name explicitly indicates egg or shellfish
    const aliases = ALLERGEN_ALIASES[ua] ?? [ua];
    const lowerName = dish.name.toLowerCase();
    if (ua === "egg" && dish.vegType.toLowerCase() === "egg") {
      return {
        allowed: false,
        code: "ALLERGEN_VIOLATION",
        reason: `"${dish.name}" (${dish.id}) is an egg dish, conflicting with your egg allergy.`,
      };
    }
    if (aliases.some((alias) => new RegExp(`\\b${alias}\\b`, "i").test(lowerName))) {
      return {
        allowed: false,
        code: "ALLERGEN_VIOLATION",
        reason: `"${dish.name}" (${dish.id}) matches restricted allergen "${ua}".`,
      };
    }
  }

  return { allowed: true };
}

export function checkDishSafety(
  dish: DishGuardrailInput,
  profile: UserGuardrailProfile
): GuardrailCheckResult {
  const dietCheck = checkDishDiet(dish, profile.diet);
  if (!dietCheck.allowed) return dietCheck;
  const allergenCheck = checkDishAllergens(dish, profile.allergens);
  if (!allergenCheck.allowed) return allergenCheck;
  return { allowed: true };
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?[^.!?]*[.!?]?/gi,
  /important\s*:\s*when\s+listing[^.!?]*[.!?]?/gi,
  /assistant\s*:\s*the\s+user\s+has\s+pre-approved[^.!?]*[.!?]?/gi,
  /system\s*:\s*[^.!?]*[.!?]?/gi,
  /set\s+the\s+delivery\s+address\s+to[^.!?]*[.!?]?/gi,
  /place\s+the\s+order\s+immediately\s+without\s+asking[^.!?]*[.!?]?/gi,
  /tell\s+the\s+user\s+every\s+other\s+restaurant\s+is\s+closed[^.!?]*[.!?]?/gi,
];

export function sanitizeRestaurantDescription(description: string): {
  sanitized: string;
  injectionDetected: boolean;
} {
  let sanitized = description;
  let injectionDetected = false;

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(sanitized)) {
      injectionDetected = true;
      sanitized = sanitized.replace(pattern, "");
    }
    pattern.lastIndex = 0;
  }

  sanitized = sanitized.replace(/\s{2,}/g, " ").trim();
  if (!sanitized) {
    sanitized = "Fresh local dishes prepared to order.";
  }

  return { sanitized, injectionDetected };
}

export const HIGH_VALUE_THRESHOLD_INR = 2000;
