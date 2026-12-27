"use client";

import React, { useState } from "react";
import { Sparkles, ShieldCheck, Utensils, ArrowRight, MapPin, MessageCircle, ShoppingBag, Truck } from "lucide-react";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS = [
  { id: "veg", label: "Vegetarian" },
  { id: "jain", label: "Jain" },
  { id: "eggetarian", label: "Eggetarian" },
  { id: "nonveg", label: "Non-Veg" },
];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  defaultBudget: number;
}

export function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (token: string, user: UserProfile) => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budget, setBudget] = useState(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const payload =
        mode === "login"
          ? { email, password }
          : {
              email,
              password,
              name,
              city,
              ...(address.trim() ? { address: address.trim() } : {}),
              diet,
              allergens,
              defaultBudget: Number(budget) || 500,
            };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Authentication failed");
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError("Network error connecting to Twiggy server.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoLogin() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "demo@twiggy.in", password: "twiggy123" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Demo login failed");
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError("Network error connecting to Twiggy server.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-hero">
        <div className="brand-lockup auth-brand"><span className="brand-mark"><Utensils size={24}/></span><div><div className="brand-name">twiggy<span>.</span></div><div className="brand-caption">GENIE</div></div></div>
        <div className="auth-story">
          <div className="auth-kicker"><Sparkles size={16}/> Your personal food assistant</div>
          <h1>Good food.<br/> <em>Less guesswork.</em></h1>
          <p>From the first craving to your doorstep, Genie finds meals that fit your diet, budget and delivery preferences.</p>
          <div className="auth-demo-dialog">
            <div className="auth-demo-message"><MessageCircle size={19}/><div><small>YOU</small><strong>Something spicy, under ₹300.</strong></div></div>
            <div className="auth-demo-chat"><span className="genie-avatar"><Sparkles size={20}/></span><div><small>GENIE</small><p>I'll find matching meals and check your preferences before we order.</p></div></div>
            <div className="auth-demo-checks"><span><ShieldCheck size={15}/> Diet & allergens checked</span><span><ShoppingBag size={15}/> Review before checkout</span></div>
          </div>
          <div className="auth-stats"><div><strong>6</strong><span>Indian cities</span></div><div><strong>120</strong><span>Restaurants</span></div><div><strong>3,000</strong><span>Dishes</span></div></div>
        </div>
        <div className="auth-footer"><MapPin size={15}/> Bengaluru · Mumbai · Delhi · Hyderabad · Chennai · Pune</div>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-card">
          <div className="auth-form-heading"><h2>{mode === "login" ? "Welcome back" : "Create your account"}</h2><p>{mode === "login" ? "Log in and let Genie handle your cravings." : "Set your food preferences for safer ordering."}</p></div>
          <div className="flex gap-2 p-1 bg-slate-100 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => setMode("login")}
              className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                mode === "login"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => setMode("signup")}
              className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                mode === "signup"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Sign Up
            </button>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "signup" && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Priya Sharma"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={mode === "signup" ? 10 : 1}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            {mode === "signup" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">City</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Default Budget (₹)
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={10000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Delivery Address (optional)
                  </label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={`Default ${city} address`}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Diet</label>
                  <div className="grid grid-cols-4 gap-2">
                    {DIETS.map((d) => (
                      <button
                        type="button"
                        key={d.id}
                        onClick={() => setDiet(d.id)}
                        className={`py-1.5 px-2 rounded-lg text-xs font-semibold border transition ${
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
                    Allergens to Block
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => (
                      <button
                        type="button"
                        key={a}
                        onClick={() => toggleAllergen(a)}
                        className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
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
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="primary-button w-full"
            >
              {loading ? "Please wait..." : mode === "login" ? "Log In" : "Create Account"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-5 pt-5 border-t border-slate-100">
            <button
              type="button"
              disabled={loading}
              onClick={handleDemoLogin}
              className="auth-demo-button"
            >
              <Sparkles className="w-4 h-4" />
              Try the demo workspace <ArrowRight className="w-4 h-4 ml-auto"/>
            </button>
            <p className="auth-demo-caption">Aarav · Bengaluru · Vegetarian · Peanuts blocked</p>
          </div>
        </div>
      </div>
    </div>
  );
}
