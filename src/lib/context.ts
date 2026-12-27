import { getCityMeta } from "./geo";

export interface ContextualSuggestion {
  timeSlot: "breakfast" | "lunch" | "snacks" | "dinner" | "late_night";
  label: string;
  city: string;
  weatherSummary: string;
  recommendedCuisines: string[];
  prompts: string[];
}

export function getContextualSuggestions(city?: string | null, date = new Date()): ContextualSuggestion {
  const meta = getCityMeta(city);
  const hour = date.getHours();

  let timeSlot: ContextualSuggestion["timeSlot"] = "dinner";
  let label = "Dinner Time";
  let recommendedCuisines = ["North Indian", "Biryani", "South Indian"];
  let prompts = [
    "Show top rated dinner spots near me under ₹350",
    "Order something comforting for dinner",
  ];

  if (hour >= 6 && hour < 11) {
    timeSlot = "breakfast";
    label = "Morning Breakfast";
    recommendedCuisines = ["South Indian", "Healthy"];
    prompts = [
      "Crispy dosa and filter coffee style breakfast under ₹250",
      "Healthy light breakfast arriving in 25 mins",
    ];
  } else if (hour >= 11 && hour < 16) {
    timeSlot = "lunch";
    label = "Lunch Hour";
    recommendedCuisines = ["Biryani", "South Indian", "North Indian", "Healthy"];
    prompts = [
      "Quick lunch thali or biryani under ₹300",
      "Kuch spicy aur filling lunch dikhao under ₹300",
    ];
  } else if (hour >= 16 && hour < 19) {
    timeSlot = "snacks";
    label = "Evening Chai & Chaat";
    recommendedCuisines = ["Street Food", "Desserts", "South Indian"];
    prompts = [
      "Evening street food snacks under ₹200",
      "Shaam ke liye kuch chatpata chaat ya snack mangwao",
    ];
  } else if (hour >= 22 || hour < 6) {
    timeSlot = "late_night";
    label = "Late Night Cravings";
    recommendedCuisines = ["Chinese", "Biryani", "Desserts"];
    prompts = [
      "Late night spicy noodles or biryani under ₹350",
      "Sweet dessert delivered fast under ₹200",
    ];
  }

  // Weather-aware boost
  if (meta.weather.condition.toLowerCase().includes("drizzle") || meta.weather.tempC <= 22) {
    recommendedCuisines = Array.from(new Set(["Street Food", "Biryani", ...recommendedCuisines]));
    prompts.unshift(`It's ${meta.weather.tempC}°C (${meta.weather.condition}) in ${meta.name} — hot & spicy comfort food under ₹300`);
  } else if (meta.weather.tempC >= 30) {
    recommendedCuisines = Array.from(new Set(["Healthy", "Desserts", ...recommendedCuisines]));
    prompts.unshift(`Warm ${meta.weather.tempC}°C in ${meta.name} — refreshing light meals or desserts under ₹250`);
  }

  return {
    timeSlot,
    label,
    city: meta.name,
    weatherSummary: `${meta.weather.condition}, ${meta.weather.tempC}°C`,
    recommendedCuisines: recommendedCuisines.slice(0, 4),
    prompts: prompts.slice(0, 3),
  };
}
