"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { X, Users, Search, Star, Clock, ArrowRight, Loader2, Link2, Sparkles } from "lucide-react";

interface RestaurantOption {
  restaurant_id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  eta_minutes: number;
  is_open: boolean;
}

export function GroupOrderModal({
  token,
  city,
  preferredRestaurantId,
  onClose,
}: {
  token: string;
  city: string;
  preferredRestaurantId?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(preferredRestaurantId ?? "");
  const [title, setTitle] = useState("");
  const [joinInput, setJoinInput] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !creating) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, creating]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/restaurants?city=${encodeURIComponent(city)}&open_only=true&limit=60`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((data) => {
        const list = (data.restaurants ?? []) as RestaurantOption[];
        setRestaurants(list);
        if (!preferredRestaurantId && list.length > 0) {
          setSelectedId((prev) => prev || list[0].restaurant_id);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not load restaurants for group ordering.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token, city, preferredRestaurantId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return restaurants.slice(0, 18);
    return restaurants
      .filter((r) => r.name.toLowerCase().includes(q) || r.cuisine.toLowerCase().includes(q))
      .slice(0, 18);
  }, [restaurants, query]);

  const selectedRest = restaurants.find((r) => r.restaurant_id === selectedId) ?? filtered[0];

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRest || creating) return;
    setCreating(true);
    setError("");
    try {
      const res = await fetch("/api/group", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          restaurant_id: selectedRest.restaurant_id,
          title: title.trim() || `${selectedRest.name} Group Order`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not create group order.");
      onClose();
      router.push(`/group/${data.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create group order.");
    } finally {
      setCreating(false);
    }
  }

  function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    const raw = joinInput.trim();
    if (!raw) return;
    const match = raw.match(/(GRP_[A-Z0-9_-]+)/i) || raw.match(/\/group\/([^/?#\s]+)/i);
    const code = (match ? match[1] : raw).trim();
    if (!code) return;
    onClose();
    router.push(`/group/${encodeURIComponent(code)}`);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !creating) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="group-modal-title"
        className="bg-white rounded-2xl max-w-2xl w-full p-5 sm:p-6 max-h-[92dvh] overflow-y-auto shadow-2xl border border-slate-200 space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </span>
            <div>
              <h2 id="group-modal-title" className="text-lg font-bold text-slate-900">
                Group Ordering
              </h2>
              <p className="text-xs text-slate-500">
                Start a shared room in {city} with per-person diet & allergen guardrails, or join a friend&apos;s link.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close group order dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleCreate} className="space-y-3 border border-slate-200 rounded-2xl p-4 bg-slate-50/50">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-orange-600" /> Start a New Group Order
            </h3>
            <span className="text-[11px] text-slate-500">Host checks out once</span>
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Room Title (optional)
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Friday Team Lunch"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Filter {city} Restaurants
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name or cuisine..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>
          </div>

          {loading ? (
            <div className="py-6 flex items-center justify-center text-xs text-slate-500 gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading open restaurants in {city}…
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
              {filtered.map((r) => {
                const active = selectedRest?.restaurant_id === r.restaurant_id;
                return (
                  <button
                    type="button"
                    key={r.restaurant_id}
                    onClick={() => setSelectedId(r.restaurant_id)}
                    className={`text-left p-2.5 rounded-xl border transition ${
                      active
                        ? "border-orange-500 bg-orange-50/70 ring-1 ring-orange-500"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="font-semibold text-xs text-slate-900 truncate">{r.name}</div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                      <span>{r.cuisine}</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Star className="w-3 h-3 text-amber-500 fill-amber-500" /> {r.rating}
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="w-3 h-3" /> {r.eta_minutes}m
                      </span>
                    </div>
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <div className="col-span-2 text-center py-4 text-xs text-slate-500">
                  No open restaurants match &ldquo;{query}&rdquo;.
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={!selectedRest || creating}
            className="primary-button w-full"
          >
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
            {creating
              ? "Creating group room..."
              : selectedRest
              ? `Create Group Room (${selectedRest.name})`
              : "Select a restaurant"}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <form onSubmit={handleJoin} className="space-y-2 border border-slate-200 rounded-2xl p-4">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Link2 className="w-4 h-4 text-slate-600" /> Join Existing Group Link or Code
          </h3>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value)}
              placeholder="Paste room link or GRP_... code"
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
            <button
              type="submit"
              disabled={!joinInput.trim()}
              className="secondary-button whitespace-nowrap"
            >
              Join Room <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
