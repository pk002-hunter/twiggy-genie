"use client";

import React, { useEffect, useRef, useState } from "react";
import { X, Search, Clock, Star, Flame, Plus, Lock, ArrowLeft, ArrowRight, ShieldCheck, Loader2, Utensils, SlidersHorizontal, ShoppingBag, ChevronDown, CheckCircle2, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { FoodVisual } from "./FoodVisual";

interface DishRow {
  dish_id: string; name: string; veg_type: string; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; eta_minutes: number; rating: number;
  nutrition?: { calories: number; protein_g: number; carbs_g: number; fat_g: number; health_score: number; tags: string[] };
}
interface RestaurantRow {
  restaurant_id: string; name: string; city: string; cuisine: string; description: string;
  rating: number; is_open: boolean; estimated_eta_minutes: number; top_matching_dishes: DishRow[];
}
const CUISINES = ["South Indian", "North Indian", "Biryani", "Chinese", "Street Food", "Healthy", "Desserts", "Seafood"];
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);

export function ExplorerModal({ token, city, onClose, onCartChanged }: {
  token: string; city: string; onClose: () => void; onCartChanged: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEta, setMaxEta] = useState("");
  const [minRating, setMinRating] = useState("");
  const [maxCalories, setMaxCalories] = useState("");
  const [healthyOnly, setHealthyOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(true);
  const [sort, setSort] = useState("recommended");
  const [menuSort, setMenuSort] = useState("recommended");
  const [menuQuery, setMenuQuery] = useState("");
  const [showFilters, setShowFilters] = useState(true);
  const [restaurants, setRestaurants] = useState<RestaurantRow[]>([]);
  const [selectedRest, setSelectedRest] = useState<RestaurantRow | null>(null);
  const [menuDishes, setMenuDishes] = useState<DishRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [replaceDish, setReplaceDish] = useState<string | null>(null);
  const [addedCount, setAddedCount] = useState(0);
  const requestId = useRef(0);

  async function loadRestaurants(overrides?: { cuisine?: string; reset?: boolean }) {
    const id = ++requestId.current;
    setLoading(true); setFeedback("");
    try {
      const qs = new URLSearchParams({ city, limit: "24" });
      if (!overrides?.reset) {
        const chosen = overrides?.cuisine ?? cuisine;
        if (query.trim()) qs.set("query", query.trim());
        if (chosen) qs.set("cuisine", chosen);
        if (maxPrice) qs.set("max_price", maxPrice);
        if (maxEta) qs.set("max_eta_minutes", maxEta);
        if (minRating) qs.set("min_rating", minRating);
        if (maxCalories) qs.set("max_calories", maxCalories);
        if (healthyOnly) qs.set("healthy_only", "true");
        if (openOnly) qs.set("open_only", "true");
      } else qs.set("open_only", "true");
      const res = await fetch(`/api/restaurants?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not find restaurants.");
      if (id === requestId.current) setRestaurants(data.restaurants ?? []);
    } catch (err) {
      if (id === requestId.current) { setRestaurants([]); setFeedback(err instanceof Error ? err.message : "Could not load restaurants."); }
    } finally { if (id === requestId.current) setLoading(false); }
  }
  useEffect(() => { void loadRestaurants(); }, [city, token]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape" && !adding) onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, adding]);
  function resetFilters() {
    setQuery(""); setCuisine(""); setMaxPrice(""); setMaxEta(""); setMinRating(""); setMaxCalories(""); setHealthyOnly(false); setOpenOnly(true); setSort("recommended");
    void loadRestaurants({ reset: true });
  }
  async function startGroupOrder() {
    if (!selectedRest || !selectedRest.is_open) return;
    setFeedback("");
    try {
      const res = await fetch("/api/group", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ restaurant_id: selectedRest.restaurant_id, title: `${selectedRest.name} Group Order` }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not start group order.");
      onClose();
      router.push(`/group/${data.code}`);
    } catch (err) {
      setFeedback(`Blocked: ${err instanceof Error ? err.message : "Could not start group order"}`);
    }
  }
  function selectCuisine(c: string) { setCuisine(c); void loadRestaurants({ cuisine: c }); }
  async function openMenu(r: RestaurantRow) {
    const id = ++requestId.current;
    setSelectedRest(r); setFeedback(""); setMenuDishes([]); setReplaceDish(null); setMenuQuery(""); setMenuSort("recommended"); setLoading(true);
    try {
      const res = await fetch(`/api/restaurants/${r.restaurant_id}/menu`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not load menu.");
      if (id === requestId.current) setMenuDishes(data.dishes ?? []);
    } catch (err) { if (id === requestId.current) setFeedback(`Blocked: ${err instanceof Error ? err.message : "Could not load menu"}`); }
    finally { if (id === requestId.current) setLoading(false); }
  }
  function backToRestaurants() {
    requestId.current++; setLoading(false); setSelectedRest(null); setFeedback(""); setReplaceDish(null);
  }
  async function handleAdd(dishId: string, replace = false) {
    if (adding) return;
    setFeedback(""); setReplaceDish(null); setAdding(dishId);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_restaurant: replace }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.error === "DIFFERENT_RESTAURANT") {
          setReplaceDish(dishId); setFeedback("Your cart contains food from another restaurant. Replace it with this dish?");
        } else setFeedback(`Blocked: ${data.message || "Unable to add dish."}`);
        return;
      }
      const dish = menuDishes.find((d)=>d.dish_id===dishId);
      setAddedCount((n)=>n+1); setFeedback(`${dish?.name ?? "Dish"} added to your cart.`); onCartChanged();
    } catch { setFeedback("Blocked: Couldn't add the dish. Please try again."); }
    finally { setAdding(null); }
  }
  const sorted = [...restaurants].sort((a,b) => sort === "rating" ? b.rating-a.rating : sort === "eta" ? a.estimated_eta_minutes-b.estimated_eta_minutes : sort === "price" ? (a.top_matching_dishes?.[0]?.price ?? Infinity)-(b.top_matching_dishes?.[0]?.price ?? Infinity) : 0);
  const dishes = menuDishes.filter((dish) => dish.name.toLowerCase().includes(menuQuery.toLowerCase())).sort((a,b) => menuSort==="price" ? a.price-b.price : menuSort==="rating" ? b.rating-a.rating : menuSort==="eta" ? a.eta_minutes-b.eta_minutes : 0);
  const feedbackError = feedback.startsWith("Blocked") || !!replaceDish || (!selectedRest && !!feedback);
  return (
    <div className="fixed inset-0 z-50 modal-overlay backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <section role="dialog" aria-modal="true" aria-label="Explore menus" className="explorer-dialog">
        <header className="explorer-header">
          <div className="heading-with-icon">
            {selectedRest ? <button disabled={!!adding} className="explorer-back" onClick={backToRestaurants} aria-label="Back to restaurants"><ArrowLeft size={21}/></button> : <span className="section-icon green"><Utensils size={21}/></span>}
            <div><h2>{selectedRest ? selectedRest.name : `Explore ${city}`}</h2><p><ShieldCheck size={14}/> Diet and allergen filters applied</p></div>
          </div>
          <div className="explorer-header-actions">{selectedRest && selectedRest.is_open && <button className="secondary-button" disabled={!!adding} onClick={startGroupOrder}><Users size={16}/> Start group order</button>}{addedCount > 0 && <button className="secondary-button" disabled={!!adding} onClick={onClose}><ShoppingBag size={16}/> View cart</button>}<button disabled={!!adding} aria-label="Close menu explorer" className="icon-button" onClick={onClose}><X size={22}/></button></div>
        </header>
        {!selectedRest ? <>
          <div className="explorer-filter-area">
            <form className="explorer-search-row" onSubmit={(e)=>{e.preventDefault();void loadRestaurants();}}>
              <div className="explorer-search"><Search size={19}/><input aria-label="Search restaurants or dishes" placeholder="Search dishes, restaurants or cuisines…" value={query} onChange={(e)=>setQuery(e.target.value)}/>{query && <button type="button" aria-label="Clear search" onClick={()=>setQuery("")}><X size={16}/></button>}</div>
              <button type="button" className="secondary-button" aria-expanded={showFilters} onClick={()=>setShowFilters(!showFilters)}><SlidersHorizontal size={17}/> Filters <ChevronDown size={14}/></button>
              <button className="primary-button" type="submit" disabled={loading}><Search size={16}/> Search</button>
            </form>
            {showFilters && <div className="explorer-filters">
              <label><span>Maximum price</span><input type="number" min={1} placeholder="Any amount" value={maxPrice} onChange={(e)=>setMaxPrice(e.target.value)}/></label>
              <label><span>Delivery time</span><select value={maxEta} onChange={(e)=>setMaxEta(e.target.value)}><option value="">Any time</option><option value="20">Within 20 min</option><option value="30">Within 30 min</option><option value="45">Within 45 min</option></select></label>
              <label><span>Restaurant rating</span><select value={minRating} onChange={(e)=>setMinRating(e.target.value)}><option value="">Any rating</option><option value="4">4.0+</option><option value="4.5">4.5+</option></select></label>
              <label><span>Max calories</span><select value={maxCalories} onChange={(e)=>setMaxCalories(e.target.value)}><option value="">Any kcal</option><option value="350">≤ 350 kcal</option><option value="450">≤ 450 kcal</option></select></label>
              <label className="filter-checkbox"><input type="checkbox" checked={healthyOnly} onChange={(e)=>setHealthyOnly(e.target.checked)}/> Healthy (75+)</label>
              <label className="filter-checkbox"><input type="checkbox" checked={openOnly} onChange={(e)=>setOpenOnly(e.target.checked)}/> Open only</label>
              <button className="text-button" onClick={resetFilters} disabled={loading}>Clear filters</button>
              <button className="primary-button" disabled={loading} onClick={()=>loadRestaurants()}>Apply filters</button>
            </div>}
          </div>
          <div className="explorer-body">
            <div className="explorer-section-heading"><h3>Explore by cuisine</h3>{cuisine && <button className="text-button" onClick={()=>selectCuisine("")}>Show all</button>}</div>
            <div className="cuisine-strip">{CUISINES.map(c=><button key={c} onClick={()=>selectCuisine(cuisine===c?"":c)} aria-pressed={cuisine===c} className={`cuisine-tile ${cuisine===c?"selected":""}`}><FoodVisual cuisine={c}/><span>{c}</span></button>)}</div>
            <div className="explorer-results-bar"><div><h3>{cuisine || "Restaurants near you"}</h3><p>{loading ? "Searching…" : `${sorted.length} matching restaurants`} · Photos are illustrative</p></div><label className="sort-field"><span>Sort by</span><select value={sort} onChange={(e)=>setSort(e.target.value)}><option value="recommended">Recommended</option><option value="rating">Top rated</option><option value="eta">Fastest delivery</option><option value="price">Matching dish price</option></select></label></div>
            {feedback && <div className="notice" role="alert">{feedback}</div>}
            {loading ? <div className="explorer-empty"><Loader2 className="animate-spin" size={27}/><strong>Finding delicious options…</strong></div> : sorted.length===0 ? <div className="explorer-empty"><Search size={29}/><strong>No matching restaurants</strong><p>Try different cuisine, price or search filters. Your safety preferences stay active.</p><button className="secondary-button" onClick={resetFilters}>Reset filters</button></div> :
              <div className="restaurant-grid">{sorted.map(r=>{
                const match = r.top_matching_dishes?.[0];
                const lowest = r.top_matching_dishes?.length ? Math.min(...r.top_matching_dishes.map(d=>d.price)) : null;
                return <button key={r.restaurant_id} className="restaurant-card" onClick={()=>openMenu(r)}>
                  <div className="restaurant-cover"><FoodVisual cuisine={r.cuisine} name={match?.name} diet={match?.veg_type}/><span className={`restaurant-open ${r.is_open?"is-open":"is-closed"}`}>{r.is_open ? <span className="open-dot"/> : <Lock size={12}/>} {r.is_open?"Open":"Closed"}</span><span className="photo-rating"><Star size={14} fill="currentColor"/> {r.rating.toFixed(1)}</span></div>
                  <div className="restaurant-card-body"><h4>{r.name}</h4><div className="restaurant-meta"><span>{r.cuisine}</span><span>·</span><span><Clock size={13}/> {r.estimated_eta_minutes} min</span></div><p>{r.description}</p>{match && <div className="matching-dish"><ShieldCheck size={14}/><span>Matching dish: <strong>{match.name}</strong></span></div>}<div className="restaurant-card-foot"><span>{lowest!==null ? `Matches from ${money(lowest)}` : "View available dishes"}</span><strong>View menu <ArrowRight size={15}/></strong></div></div>
                </button>;
              })}</div>}
          </div>
        </> : <>
          <div className="menu-banner"><FoodVisual cuisine={selectedRest.cuisine} name={selectedRest.top_matching_dishes?.[0]?.name} diet={selectedRest.top_matching_dishes?.[0]?.veg_type}/><div className="menu-banner-content"><span>{selectedRest.cuisine} · {selectedRest.city}</span><h3>{selectedRest.name}</h3><div><span><Star size={15} fill="currentColor"/> {selectedRest.rating.toFixed(1)}</span><span><Clock size={15}/> {selectedRest.estimated_eta_minutes} min</span><span>{selectedRest.is_open?"Open for orders":"Currently closed"}</span></div><small>Illustrative food photography</small></div></div>
          <div className="menu-searchbar"><div className="explorer-search"><Search size={18}/><input aria-label="Search this restaurant menu" placeholder="Find a dish on this menu…" value={menuQuery} onChange={(e)=>setMenuQuery(e.target.value)}/></div><label className="sort-field"><select aria-label="Sort dishes" value={menuSort} onChange={(e)=>setMenuSort(e.target.value)}><option value="recommended">Recommended</option><option value="price">Price: low to high</option><option value="rating">Top rated</option><option value="eta">Fastest delivery</option></select></label></div>
          <div className="explorer-body menu-body">
            {feedback && <div className={`explorer-feedback ${feedbackError?"feedback-error":"feedback-success"}`} role={feedbackError?"alert":"status"}>{feedbackError?<ShieldCheck size={19}/>:<CheckCircle2 size={19}/>}<div><p>{feedback}</p>{replaceDish&&<div className="flex gap-2 mt-2"><button className="primary-button" disabled={!!adding} onClick={()=>handleAdd(replaceDish,true)}>Replace cart</button><button className="secondary-button" disabled={!!adding} onClick={()=>{setReplaceDish(null);setFeedback("");}}>Keep cart</button></div>}</div></div>}
            {!selectedRest.is_open && <div className="notice"><Lock size={16}/> This restaurant is closed. Adding dishes is disabled.</div>}
            <div className="explorer-section-heading"><h3>{loading?"Loading menu…":`${dishes.length} matching dishes`}</h3><span>Illustrative photos</span></div>
            {loading ? <div className="explorer-empty"><Loader2 size={27} className="animate-spin"/><strong>Loading menu…</strong></div> : dishes.length===0 ? <div className="explorer-empty"><Utensils size={29}/><strong>No dishes match</strong><p>Try a different search. Your dietary and allergen preferences remain active.</p></div> :
             <div className="dish-grid">{dishes.map(d=><article key={d.dish_id} className="dish-card">
                <div className="dish-photo-wrap"><FoodVisual cuisine={selectedRest.cuisine} name={d.name} diet={d.veg_type}/><span className={`diet-badge diet-${d.veg_type}`}><span/>{d.veg_type==="veg"?"Veg":d.veg_type==="egg"?"Egg":"Non-veg"}</span></div>
                <div className="dish-card-body"><div className="dish-name-row"><h4>{d.name}</h4>{d.jain_friendly&&<span className="jain-tag">Jain</span>}</div><div className="dish-metrics"><span><Star size={13} fill="currentColor"/> {d.rating.toFixed(1)}</span><span><Clock size={13}/> {d.eta_minutes} min</span><span><Flame size={13}/> {d.spice_level}/5</span></div>
                 {d.nutrition && <div className="text-[11px] text-slate-600 mt-1 flex flex-wrap gap-1.5"><span>{d.nutrition.calories} kcal</span><span>·</span><span>{d.nutrition.protein_g}g protein</span><span>·</span><span className="font-semibold text-emerald-700">Score {d.nutrition.health_score}</span></div>}
                 {!!d.allergens?.length && <div className="dish-allergens">Contains: {d.allergens.map(a=>a.replace(/_/g," ")).join(", ")}</div>}
                 <div className="dish-card-foot"><strong>{money(d.price)}</strong><button className="primary-button" disabled={!selectedRest.is_open||!!adding} aria-label={`Add ${d.name} to cart`} onClick={()=>handleAdd(d.dish_id)}>{adding===d.dish_id?<Loader2 size={15} className="animate-spin"/>:<Plus size={16}/>} Add</button></div>
                </div></article>)}</div>}
          </div>
        </>}
        <footer className="explorer-footer"><span><ShieldCheck size={15}/> Server-enforced preferences · Photos are AI-generated examples</span>{selectedRest && <button className="primary-button" disabled={!!adding} onClick={onClose}><ShoppingBag size={17}/> View cart <ArrowRight size={15}/></button>}</footer>
      </section>
    </div>
  );
}
