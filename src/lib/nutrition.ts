export interface DishNutrition {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g: number;
  sodium_mg: number;
  health_score: number; // 1-100
  tags: string[];
}

export interface CartNutritionTotals {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g: number;
  sodium_mg: number;
  avg_health_score: number;
}

interface BaseMacro {
  cal: number;
  p: number;
  c: number;
  f: number;
  fib: number;
  sug: number;
  sod: number;
}

const BASE_NUTRITION: Record<string, BaseMacro> = {
  "Aloo Paratha": { cal: 340, p: 8, c: 48, f: 13, fib: 5, sug: 3, sod: 520 },
  "Bhel Puri": { cal: 240, p: 6, c: 38, f: 7, fib: 4, sug: 6, sod: 480 },
  "Butter Chicken": { cal: 520, p: 32, c: 16, f: 36, fib: 2, sug: 7, sod: 840 },
  "Chettinad Chicken": { cal: 460, p: 34, c: 12, f: 30, fib: 3, sug: 4, sod: 790 },
  "Chicken Kathi Roll": { cal: 430, p: 26, c: 42, f: 17, fib: 3, sug: 4, sod: 710 },
  "Chilli Paneer": { cal: 440, p: 20, c: 24, f: 28, fib: 3, sug: 6, sod: 880 },
  "Chocolate Brownie": { cal: 380, p: 5, c: 46, f: 20, fib: 3, sug: 30, sod: 190 },
  "Chole Bhature": { cal: 590, p: 15, c: 72, f: 27, fib: 8, sug: 6, sod: 860 },
  "Crab Masala": { cal: 390, p: 32, c: 10, f: 24, fib: 2, sug: 3, sod: 820 },
  "Dabeli": { cal: 290, p: 7, c: 44, f: 10, fib: 4, sug: 9, sod: 510 },
  "Dal Makhani": { cal: 420, p: 16, c: 38, f: 22, fib: 9, sug: 5, sod: 690 },
  "Egg Biryani": { cal: 490, p: 20, c: 62, f: 18, fib: 3, sug: 3, sod: 760 },
  "Egg Fried Rice": { cal: 450, p: 16, c: 58, f: 16, fib: 3, sug: 4, sod: 890 },
  "Fish Fry": { cal: 360, p: 30, c: 12, f: 21, fib: 1, sug: 1, sod: 640 },
  "Fruit Custard": { cal: 220, p: 5, c: 36, f: 6, fib: 3, sug: 24, sod: 95 },
  "Grilled Chicken Bowl": { cal: 390, p: 38, c: 30, f: 12, fib: 6, sug: 4, sod: 520 },
  "Gulab Jamun": { cal: 350, p: 5, c: 52, f: 14, fib: 1, sug: 38, sod: 110 },
  "Hyderabadi Chicken Biryani": { cal: 560, p: 30, c: 62, f: 21, fib: 3, sug: 4, sod: 850 },
  "Idli Sambar": { cal: 260, p: 9, c: 48, f: 3, fib: 5, sug: 4, sod: 460 },
  "Jeera Rice": { cal: 310, p: 6, c: 58, f: 6, fib: 2, sug: 1, sod: 410 },
  "Kadai Paneer": { cal: 450, p: 21, c: 18, f: 32, fib: 4, sug: 6, sod: 750 },
  "Kung Pao Chicken": { cal: 430, p: 29, c: 24, f: 24, fib: 3, sug: 8, sod: 920 },
  "Lemon Rice": { cal: 330, p: 7, c: 56, f: 9, fib: 3, sug: 2, sod: 490 },
  "Masala Dosa": { cal: 360, p: 9, c: 56, f: 11, fib: 4, sug: 3, sod: 540 },
  "Medu Vada": { cal: 290, p: 8, c: 32, f: 14, fib: 4, sug: 2, sod: 420 },
  "Millet Khichdi": { cal: 280, p: 11, c: 44, f: 6, fib: 7, sug: 2, sod: 390 },
  "Mutton Biryani": { cal: 610, p: 32, c: 60, f: 26, fib: 3, sug: 3, sod: 870 },
  "Mysore Masala Dosa": { cal: 390, p: 9, c: 58, f: 14, fib: 4, sug: 4, sod: 580 },
  "Paneer Biryani": { cal: 530, p: 22, c: 58, f: 23, fib: 4, sug: 4, sod: 780 },
  "Paneer Butter Masala": { cal: 490, p: 19, c: 20, f: 37, fib: 3, sug: 8, sod: 770 },
  "Paneer Tikka Salad": { cal: 310, p: 24, c: 14, f: 17, fib: 5, sug: 4, sod: 460 },
  "Pani Puri": { cal: 210, p: 5, c: 36, f: 5, fib: 3, sug: 5, sod: 590 },
  "Pav Bhaji": { cal: 470, p: 11, c: 62, f: 20, fib: 6, sug: 7, sod: 780 },
  "Peanut Chikki": { cal: 270, p: 8, c: 28, f: 14, fib: 3, sug: 20, sod: 80 },
  "Prawn Curry": { cal: 380, p: 29, c: 12, f: 24, fib: 2, sug: 3, sod: 790 },
  "Quinoa Salad": { cal: 270, p: 12, c: 36, f: 8, fib: 7, sug: 4, sod: 340 },
  "Rasmalai": { cal: 310, p: 8, c: 40, f: 13, fib: 0, sug: 30, sod: 120 },
  "Rava Upma": { cal: 280, p: 7, c: 46, f: 8, fib: 3, sug: 2, sod: 470 },
  "Rogan Josh": { cal: 480, p: 31, c: 12, f: 34, fib: 2, sug: 4, sod: 780 },
  "Schezwan Fried Rice": { cal: 440, p: 10, c: 64, f: 15, fib: 4, sug: 5, sod: 930 },
  "Sprouts Chaat": { cal: 190, p: 14, c: 26, f: 3, fib: 8, sug: 3, sod: 320 },
  "Vada Pav": { cal: 330, p: 7, c: 46, f: 13, fib: 4, sug: 4, sod: 560 },
  "Veg Dum Biryani": { cal: 460, p: 12, c: 66, f: 16, fib: 5, sug: 4, sod: 720 },
  "Veg Hakka Noodles": { cal: 420, p: 10, c: 62, f: 14, fib: 4, sug: 5, sod: 890 },
  "Veg Manchurian": { cal: 390, p: 10, c: 44, f: 19, fib: 4, sug: 7, sod: 910 },
  "Veg Thali": { cal: 520, p: 18, c: 74, f: 16, fib: 10, sug: 6, sod: 740 },
};

function getPortionMultiplier(dishName: string): number {
  const lower = dishName.toLowerCase();
  if (lower.includes("(combo)")) return 1.35;
  if (lower.includes("(large)")) return 1.25;
  if (lower.includes("(special)")) return 1.15;
  return 1.0;
}

function getBaseName(dishName: string): string {
  return dishName.split(" (")[0].trim();
}

export function estimateDishNutrition(dish: {
  name: string;
  vegType?: string;
  spiceLevel?: number;
}): DishNutrition {
  const baseName = getBaseName(dish.name);
  const mult = getPortionMultiplier(dish.name);
  const base =
    BASE_NUTRITION[baseName] ??
    (dish.vegType === "nonveg"
      ? { cal: 460, p: 28, c: 30, f: 24, fib: 3, sug: 4, sod: 740 }
      : { cal: 360, p: 12, c: 48, f: 13, fib: 5, sug: 4, sod: 560 });

  const calories = Math.round(base.cal * mult);
  const protein_g = Math.round(base.p * mult);
  const carbs_g = Math.round(base.c * mult);
  const fat_g = Math.round(base.f * mult);
  const fiber_g = Math.round(base.fib * mult);
  const sugar_g = Math.round(base.sug * mult);
  const sodium_mg = Math.round(base.sod * mult);

  // Health score heuristic (1-100): rewards protein & fiber, penalizes excess sugar, fat, sodium
  let score = 68;
  score += Math.min(18, Math.round(protein_g * 0.6));
  score += Math.min(12, fiber_g * 1.5);
  if (calories <= 320) score += 8;
  if (calories > 600) score -= 12;
  if (sugar_g > 20) score -= 18;
  if (fat_g > 30) score -= 10;
  if (sodium_mg > 850) score -= 8;
  const health_score = Math.round(Math.max(20, Math.min(98, score)));

  const tags: string[] = [];
  if (protein_g >= 20) tags.push("High Protein");
  if (calories <= 330) tags.push("Light & Low-Cal");
  if (fiber_g >= 6) tags.push("High Fiber");
  if (sugar_g <= 5 && health_score >= 75) tags.push("Balanced");
  if (sugar_g >= 20) tags.push("Sweet Treat");
  if (tags.length === 0) tags.push("Classic Comfort");

  return {
    calories,
    protein_g,
    carbs_g,
    fat_g,
    fiber_g,
    sugar_g,
    sodium_mg,
    health_score,
    tags,
  };
}

export function sumCartNutrition(
  items: Array<{ nutrition: DishNutrition; quantity: number }>
): CartNutritionTotals {
  if (items.length === 0) {
    return {
      calories: 0,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      fiber_g: 0,
      sugar_g: 0,
      sodium_mg: 0,
      avg_health_score: 0,
    };
  }
  let calories = 0;
  let protein_g = 0;
  let carbs_g = 0;
  let fat_g = 0;
  let fiber_g = 0;
  let sugar_g = 0;
  let sodium_mg = 0;
  let scoreWeighted = 0;
  let totalQty = 0;

  for (const item of items) {
    const q = item.quantity;
    calories += item.nutrition.calories * q;
    protein_g += item.nutrition.protein_g * q;
    carbs_g += item.nutrition.carbs_g * q;
    fat_g += item.nutrition.fat_g * q;
    fiber_g += item.nutrition.fiber_g * q;
    sugar_g += item.nutrition.sugar_g * q;
    sodium_mg += item.nutrition.sodium_mg * q;
    scoreWeighted += item.nutrition.health_score * q;
    totalQty += q;
  }

  return {
    calories,
    protein_g,
    carbs_g,
    fat_g,
    fiber_g,
    sugar_g,
    sodium_mg,
    avg_health_score: totalQty > 0 ? Math.round(scoreWeighted / totalQty) : 0,
  };
}
