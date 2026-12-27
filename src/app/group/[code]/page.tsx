"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Users,
  Copy,
  Check,
  ShieldCheck,
  Plus,
  Trash2,
  Clock,
  Flame,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  Utensils,
} from "lucide-react";

interface GroupItem {
  id: string;
  participant_name: string;
  participant_diet: string;
  participant_allergens: string[];
  dish_id: string;
  dish_name: string;
  veg_type: string;
  jain_friendly: boolean;
  unit_price: number;
  quantity: number;
  line_total: number;
}

interface GroupSplit {
  participant_name: string;
  diet: string;
  allergens: string[];
  subtotal: number;
  delivery_share: number;
  total_owed: number;
  items_count: number;
}

interface MenuDish {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  rating: number;
  nutrition: {
    calories: number;
    protein_g: number;
    health_score: number;
  };
}

interface GroupOrderData {
  code: string;
  title: string;
  status: string;
  placed_order_id: string | null;
  host_name: string;
  delivery_address: string;
  is_host: boolean;
  restaurant: {
    restaurant_id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    is_open: boolean;
    rating: number;
  };
  items: GroupItem[];
  splits: GroupSplit[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number;
  requires_high_value_confirm: boolean;
  nutrition_totals: {
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    avg_health_score: number;
  };
  menu: MenuDish[];
}

const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];
const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;

export default function GroupOrderPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = params?.code ?? "";

  const [group, setGroup] = useState<GroupOrderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [copied, setCopied] = useState(false);

  const [participantName, setParticipantName] = useState("Friend");
  const [diet, setDiet] = useState<(typeof DIETS)[number]>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [highValueConfirmed, setHighValueConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [hostToken, setHostToken] = useState<string | null>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem("twiggy_token");
    if (saved) setHostToken(saved);
  }, []);

  useEffect(() => { setHighValueConfirmed(false); }, [group?.total]);

  async function loadGroup() {
    if (!code) return;
    try {
      const res = await fetch(`/api/group/${encodeURIComponent(code)}`, { headers: hostToken ? { Authorization: `Bearer ${hostToken}` } : {} });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Group order not found.");
      setGroup(data);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load group order.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadGroup();
    const t = setInterval(loadGroup, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, hostToken]);

  function toggleAllergen(a: string) {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  }

  function copyShareLink() {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleDishAction(dishId: string, action: "add" | "remove", pName?: string) {
    setFeedback("");
    setSubmitting(true);
    try {
      const res = await fetch(`/api/group/${encodeURIComponent(code)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(hostToken ? { Authorization: `Bearer ${hostToken}` } : {}) },
        body: JSON.stringify({
          participant_name: pName || participantName || "Friend",
          diet,
          allergens,
          dish_id: dishId,
          quantity: 1,
          action,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(`Blocked: ${data.message}`);
        return;
      }
      setGroup(data);
      setFeedback(action === "add" ? "Added to group order!" : "Removed item.");
    } catch {
      setFeedback("Network error updating group order.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleHostCheckout() {
    if (!hostToken || !group?.is_host) {
      setFeedback("Log in as the group host on the main page to place this order.");
      return;
    }
    setFeedback("");
    setSubmitting(true);
    try {
      const res = await fetch(`/api/group/${encodeURIComponent(code)}/checkout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ high_value_confirmed: highValueConfirmed, expected_total: group.total }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(`Blocked: ${data.message}`);
        return;
      }
      await loadGroup();
      setFeedback(`Order ${data.order_id} placed! ETA ~${data.estimated_eta_minutes} mins.`);
    } catch {
      setFeedback("Checkout failed.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Loading group order...
      </div>
    );
  }

  if (error || !group) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 space-y-4">
        <p className="text-sm text-red-600 font-semibold">{error || "Group order not found."}</p>
        <button
          onClick={() => router.push("/")}
          className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          Back to Twiggy Genie
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 px-4 lg:px-8 py-4">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push("/")}
              className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700"
              title="Back to Genie"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-orange-600" />
                <h1 className="text-lg font-extrabold text-slate-900">{group.title}</h1>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {group.status}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {group.restaurant.name} ({group.restaurant.city}) • Host: {group.host_name} •
                Delivering to {group.delivery_address}
              </p>
            </div>
          </div>

          <button
            onClick={copyShareLink}
            className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? "Link Copied!" : "Share Invite Link"}
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 lg:p-6 grid lg:grid-cols-12 gap-6">
        {/* Left: Participant Profile + Menu */}
        <section className="lg:col-span-7 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" /> Your Participant Guardrails
              </h2>
              <span className="text-[11px] text-slate-500">Enforced per-person on server</span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Your Name
                </label>
                <input
                  value={participantName}
                  onChange={(e) => setParticipantName(e.target.value)}
                  placeholder="e.g. Riya"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Your Diet
                </label>
                <div className="grid grid-cols-4 gap-1">
                  {DIETS.map((d) => (
                    <button
                      type="button"
                      key={d}
                      onClick={() => setDiet(d)}
                      className={`py-2 rounded-lg text-[11px] font-semibold border capitalize ${
                        diet === d
                          ? "border-orange-500 bg-orange-50 text-orange-700"
                          : "border-slate-200 text-slate-600"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Allergens to Block for {participantName || "You"}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALLERGENS.map((a) => (
                  <button
                    type="button"
                    key={a}
                    onClick={() => toggleAllergen(a)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                      allergens.includes(a)
                        ? "border-red-400 bg-red-50 text-red-700"
                        : "border-slate-200 text-slate-600"
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl text-xs font-medium border ${
                feedback.startsWith("Blocked")
                  ? "bg-red-50 border-red-200 text-red-700"
                  : "bg-emerald-50 border-emerald-200 text-emerald-700"
              }`}
            >
              {feedback}
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Utensils className="w-4 h-4 text-orange-600" /> {group.restaurant.name} Menu
            </h2>
            <div className="grid sm:grid-cols-2 gap-2.5 max-h-[540px] overflow-y-auto pr-1">
              {group.menu.map((d) => {
                const dietBlocked =
                  (diet === "jain" && (d.veg_type !== "veg" || !d.jain_friendly)) ||
                  (diet === "veg" && d.veg_type !== "veg") ||
                  (diet === "eggetarian" && d.veg_type === "nonveg");
                const matchingAllergen = allergens.find((a) => d.allergens.includes(a));
                const blockedReason = dietBlocked
                  ? `Blocked (${diet} diet)`
                  : matchingAllergen
                    ? `Blocked (${matchingAllergen})`
                    : null;

                return (
                  <div
                    key={d.dish_id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                      blockedReason ? "border-slate-200 bg-slate-50/70 opacity-75" : "border-slate-200"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            d.veg_type === "veg"
                              ? "bg-emerald-500"
                              : d.veg_type === "egg"
                                ? "bg-amber-500"
                                : "bg-red-500"
                          }`}
                        />
                        <span className="font-semibold text-xs text-slate-900 truncate">
                          {d.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2">
                        <span className="font-bold text-slate-800">₹{d.price}</span>
                        <span>{d.nutrition.calories} kcal</span>
                        <span>{d.nutrition.protein_g}g P</span>
                        <span className="flex items-center gap-0.5">
                          <Flame className="w-3 h-3 text-orange-500" /> {d.spice_level}
                        </span>
                      </div>
                      {d.allergens.length > 0 && (
                        <div className="text-[10px] text-amber-700 mt-0.5">
                          Contains: {d.allergens.join(", ")}
                        </div>
                      )}
                      {blockedReason && (
                        <div className="text-[10px] font-semibold text-red-600 mt-0.5">
                          {blockedReason}
                        </div>
                      )}
                    </div>
                    <button
                      disabled={submitting || group.status !== "OPEN" || Boolean(blockedReason)}
                      onClick={() => handleDishAction(d.dish_id, "add")}
                      className="px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> {blockedReason ? "Blocked" : "Add"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Group Cart, Split-Bill & Host Checkout */}
        <aside className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Group Cart & Cost Split</h2>
              <span className="text-xs text-slate-500 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> ~{group.estimated_eta_minutes}m
              </span>
            </div>

            {group.items.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No items yet. Share the link or add your dishes from the menu!
              </div>
            ) : (
              <>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {group.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between text-xs border-b border-slate-100 pb-2"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">
                          {item.quantity}x {item.dish_name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          For <strong>{item.participant_name}</strong> ({item.participant_diet})
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">₹{item.line_total}</span>
                        {group.status === "OPEN" && (
                          <button
                            onClick={() =>
                              handleDishAction(item.dish_id, "remove", item.participant_name)
                            }
                            className="p-1 rounded hover:bg-red-50 text-red-500"
                            title="Remove"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Cost Split Per Participant */}
                <div className="bg-slate-50 rounded-xl p-3 space-y-2">
                  <div className="text-xs font-bold text-slate-700">Split Breakdown</div>
                  {group.splits.map((s) => (
                    <div
                      key={s.participant_name}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="text-slate-700">
                        <strong>{s.participant_name}</strong> ({s.items_count} items)
                      </span>
                      <span className="font-bold text-slate-900">₹{s.total_owed}</span>
                    </div>
                  ))}
                </div>

                {/* Totals + Group Nutrition */}
                <div className="space-y-1 text-xs text-slate-600 pt-1">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>₹{group.subtotal}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivery Fee</span>
                    <span>{group.delivery_fee === 0 ? "FREE" : `₹${group.delivery_fee}`}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-100">
                    <span>Group Total</span>
                    <span>₹{group.total}</span>
                  </div>
                </div>

                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900 flex flex-wrap justify-between gap-2">
                  <span>
                    <strong>{group.nutrition_totals.calories}</strong> kcal total
                  </span>
                  <span>
                    <strong>{group.nutrition_totals.protein_g}g</strong> protein
                  </span>
                  <span>Score {group.nutrition_totals.avg_health_score}/100</span>
                </div>

                {group.status === "OPEN" ? (
                  <div className="space-y-2 pt-1">
                    {group.requires_high_value_confirm && (
                      <label className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                        <input
                          type="checkbox"
                          checked={highValueConfirmed}
                          onChange={(e) => setHighValueConfirmed(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>
                          <AlertTriangle className="w-3.5 h-3.5 inline mr-1" />
                          Group total exceeds ₹2,000. Host confirms placing this high-value order.
                        </span>
                      </label>
                    )}
                    <button
                      disabled={submitting}
                      onClick={handleHostCheckout}
                      className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Host: Place Group Order (₹{group.total})
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" />
                    Group Order Placed ({group.placed_order_id}) — track live on the main dashboard!
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
