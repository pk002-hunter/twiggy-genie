"use client";

import React, { useEffect, useState } from "react";
import { X, Search, Clock, Star, Flame, Plus, Lock } from "lucide-react";

interface DishRow {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  eta_minutes: number;
  rating: number;
}

interface RestaurantRow {
  restaurant_id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  is_open: boolean;
  estimated_eta_minutes: number;
  top_matching_dishes: DishRow[];
}

export function ExplorerModal({
  token,
  city,
  onClose,
  onCartChanged,
}: {
  token: string;
  city: string;
  onClose: () => void;
  onCartChanged: () => void;
}) {
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [restaurants, setRestaurants] = useState<RestaurantRow[]>([]);
  const [selectedRest, setSelectedRest] = useState<RestaurantRow | null>(null);
  const [menuDishes, setMenuDishes] = useState<DishRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState("");

  async function loadRestaurants() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ city, limit: "24" });
      if (query.trim()) qs.set("query", query.trim());
      if (cuisine) qs.set("cuisine", cuisine);
      if (maxPrice) qs.set("max_price", maxPrice);
      const res = await fetch(`/api/restaurants?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setRestaurants(data.restaurants ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadRestaurants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, cuisine]);

  async function openMenu(r: RestaurantRow) {
    setSelectedRest(r);
    setFeedback("");
    const res = await fetch(`/api/restaurants/${r.restaurant_id}/menu`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    setMenuDishes(data.dishes ?? []);
  }

  async function handleAdd(dishId: string) {
    setFeedback("");
    const res = await fetch("/api/cart/items", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_restaurant: true }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedback(`Blocked: ${data.message}`);
      return;
    }
    setFeedback("Added to cart!");
    onCartChanged();
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-4xl w-full h-[82vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {selectedRest ? `${selectedRest.name} — Menu` : `Explore Restaurants in ${city}`}
            </h2>
            <p className="text-xs text-slate-500">
              Automatically filtered by your diet & allergen guardrails
            </p>
          </div>
          <div className="flex items-center gap-2">
            {selectedRest && (
              <button
                onClick={() => setSelectedRest(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-white"
              >
                ← Back to Restaurants
              </button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {!selectedRest ? (
          <>
            <div className="p-3 border-b border-slate-100 flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && loadRestaurants()}
                  placeholder="Search dish or restaurant..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <select
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="">All Cuisines</option>
                {["South Indian", "North Indian", "Biryani", "Chinese", "Street Food", "Healthy", "Desserts", "Seafood"].map(
                  (c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  )
                )}
              </select>
              <input
                type="number"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Max ₹"
                className="w-24 px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <button
                onClick={loadRestaurants}
                className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-semibold hover:bg-orange-700"
              >
                Filter
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 grid sm:grid-cols-2 gap-3">
              {loading ? (
                <div className="col-span-2 text-center py-12 text-sm text-slate-500">
                  Loading restaurants...
                </div>
              ) : restaurants.length === 0 ? (
                <div className="col-span-2 text-center py-12 text-sm text-slate-500">
                  No safe matching restaurants found.
                </div>
              ) : (
                restaurants.map((r) => (
                  <button
                    key={r.restaurant_id}
                    onClick={() => openMenu(r)}
                    className="text-left p-4 rounded-xl border border-slate-200 hover:border-orange-400 hover:shadow-md transition bg-white flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-slate-900">{r.name}</span>
                        {r.is_open ? (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                            Open
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 flex items-center gap-1">
                            <Lock className="w-3 h-3" /> Closed
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">{r.cuisine}</div>
                      <p className="text-xs text-slate-600 mt-2 line-clamp-2">{r.description}</p>
                    </div>

                    <div className="flex items-center gap-4 mt-3 pt-2 border-t border-slate-100 text-xs text-slate-600">
                      <span className="flex items-center gap-1 font-semibold text-amber-600">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        {r.rating}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" /> ~{r.estimated_eta_minutes}m
                      </span>
                      <span className="ml-auto text-orange-600 font-semibold">View Menu →</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            {feedback && (
              <div
                className={`p-2.5 rounded-xl text-xs font-medium ${
                  feedback.startsWith("Blocked")
                    ? "bg-red-50 text-red-700 border border-red-200"
                    : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                }`}
              >
                {feedback}
              </div>
            )}
            {!selectedRest.is_open && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium">
                This restaurant is currently closed — ordering is disabled by server guardrails.
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-2.5">
              {menuDishes.map((d) => (
                <div
                  key={d.dish_id}
                  className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          d.veg_type === "veg"
                            ? "bg-emerald-500"
                            : d.veg_type === "egg"
                              ? "bg-amber-500"
                              : "bg-red-500"
                        }`}
                      />
                      <span className="font-semibold text-sm text-slate-900">{d.name}</span>
                      {d.jain_friendly && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                          Jain
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex items-center gap-2.5">
                      <span className="font-semibold text-slate-800">₹{d.price}</span>
                      <span className="flex items-center gap-0.5">
                        <Clock className="w-3 h-3" /> {d.eta_minutes}m
                      </span>
                      <span className="flex items-center gap-0.5">
                        <Flame className="w-3 h-3 text-orange-500" /> {d.spice_level}/5
                      </span>
                    </div>
                  </div>
                  <button
                    disabled={!selectedRest.is_open}
                    onClick={() => handleAdd(d.dish_id)}
                    className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
