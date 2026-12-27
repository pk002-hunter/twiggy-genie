"use client";

import React from "react";

// The 4×4 sheet is generated illustrative food photography, not restaurant-provided photos.
// The real dish name, ingredients/allergens, diet and price always come from the commerce API.
export function foodTile(cuisine: string, name = "", diet = ""): number {
  const c = cuisine.toLowerCase();
  const n = name.toLowerCase();
  if (diet === "nonveg") {
    if (/fish|prawn|seafood|crab|shrimp/.test(n) || c === "seafood") return 7;
    return /biryani/.test(n) || c === "biryani" ? 8 : 9;
  }
  if (diet === "egg" || diet === "eggetarian") return 10;
  if (/lassi|juice|shake|fruit/.test(n)) return 15;
  if (/biryani/.test(n) || c === "biryani") return 0;
  if (/dosa|idli|vada|upma|sambar/.test(n)) return 2;
  if (/momo|dumpling/.test(n)) return 12;
  if (/noodle|manchurian|fried rice|chilli paneer/.test(n) || c === "chinese") return 3;
  if (/samosa|pakora/.test(n)) return 14;
  if (/chaat|puri|pav|dabeli/.test(n) && c !== "healthy") return 4;
  if (/salad|sprout|quinoa|bowl/.test(n) || c === "healthy") return 5;
  if (/gulab|jalebi|rasmalai|halwa|dessert|kheer|kulfi|ice cream|rasgulla/.test(n) || c === "desserts") return 6;
  if (/rajma|chole|chana/.test(n)) return 13;
  if (/paneer|naan|korma|kofta/.test(n)) return 1;
  if (c === "south indian") return 2;
  if (c === "street food") return 4;
  if (c === "north indian") return 1;
  if (c === "seafood" && !diet) return 7;
  return 11;
}

export function FoodVisual({ cuisine, name, diet, className = "" }: {
  cuisine: string; name?: string; diet?: string; className?: string;
}) {
  const tile = foodTile(cuisine, name, diet);
  return (
    <div className={`food-visual ${className}`} aria-hidden="true">
      <div className="food-visual-art" style={{
        backgroundPosition: `${(tile % 4) * 100 / 3}% ${Math.floor(tile / 4) * 100 / 3}%`,
      }}/>
    </div>
  );
}
