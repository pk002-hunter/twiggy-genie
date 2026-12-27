"use client";

import React, { useState, useEffect } from "react";
import { X, Save, ShieldCheck } from "lucide-react";
import { UserProfile } from "./AuthScreen";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS: Array<{ id: UserProfile["diet"]; label: string }> = [
  { id: "veg", label: "Vegetarian" },
  { id: "jain", label: "Jain" },
  { id: "eggetarian", label: "Eggetarian" },
  { id: "nonveg", label: "Non-Veg" },
];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

export function ProfileModal({
  token,
  user,
  onClose,
  onUpdated,
}: {
  token: string;
  user: UserProfile;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
}) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<UserProfile["diet"]>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [defaultBudget, setDefaultBudget] = useState(user.defaultBudget);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const listener = (e: KeyboardEvent) => { if (e.key === "Escape" && !saving) onClose(); };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [onClose, saving]);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name,
          city,
          address,
          diet,
          allergens,
          defaultBudget: Number(defaultBudget) || 500,
        }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        onUpdated(data.user);
        onClose();
      } else {
        setError(data.message || "Could not save your preferences. Check the fields.");
      }
    } catch {
      setError("Could not connect to the server. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 modal-overlay backdrop-blur-sm flex items-center justify-center p-4">
      <div role="dialog" aria-modal="true" aria-label="Your preferences" className="app-modal bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between mb-4">
          <div><h2 className="text-xl font-bold text-slate-900">Your preferences</h2><p className="text-xs text-slate-500 mt-1 flex items-center gap-1"><ShieldCheck size={14} className="text-emerald-700"/> Server-enforced diet and allergen checks</p></div>
          <button aria-label="Close preferences" disabled={saving} onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {error && <div className="notice" role="alert">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Name</label>
              <input
                value={name}
                required
                aria-label="Name"
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">City</label>
              <select
                value={city}
                aria-label="City"
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Delivery Address
              </label>
              <input
                value={address}
                required
                aria-label="Delivery address"
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Budget (₹)
              </label>
              <input
                type="number"
                required
                min={50}
                max={10000}
                aria-label="Default budget in rupees"
                value={defaultBudget}
                onChange={(e) => setDefaultBudget(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">Diet</label>
            <div className="grid grid-cols-4 gap-2">
              {DIETS.map((d) => (
                <button
                  type="button"
                  key={d.id}
                  aria-pressed={diet === d.id}
                  onClick={() => setDiet(d.id)}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold border transition ${
                    diet === d.id
                      ? "border-orange-500 bg-orange-50 text-orange-700"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Blocked Allergens (enforced in code)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGENS.map((a) => (
                <button
                  type="button"
                  key={a}
                  aria-pressed={allergens.includes(a)}
                  onClick={() => toggleAllergen(a)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition ${
                    allergens.includes(a)
                      ? "border-red-400 bg-red-50 text-red-700"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="primary-button"
            >
              <Save className="w-4 h-4" />
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
