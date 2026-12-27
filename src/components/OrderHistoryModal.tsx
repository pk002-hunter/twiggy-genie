"use client";

import React, { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Clock, History, Loader2, MessageSquare, Package, Star, Truck, X } from "lucide-react";
import { FoodVisual } from "./FoodVisual";

type Review = { rating: number; text: string; reviewed_at: string | null };
type HistoryOrder = {
  order_id: string; status: string; placed_at: string; total: number;
  restaurant: { name: string; city: string; cuisine: string };
  items: Array<{ name: string; quantity: number; line_total: number }>;
  review: Review | null;
};
const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n);
const orderDate = (date: string) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(date));
const statusText: Record<string, string> = { PLACED: "Order placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "Out for delivery", DELIVERED: "Delivered", CANCELLED: "Cancelled" };
const labels = ["Poor", "Fair", "Good", "Very good", "Excellent"];

export function OrderHistoryModal({ token, onClose, onTrack }: { token: string; onClose: () => void; onTrack: (id: string) => void }) {
  const [orders, setOrders] = useState<HistoryOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | "review" | "rated">("all");
  const [editing, setEditing] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [reviewText, setReviewText] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  async function loadHistory() {
    setLoading(true); setError("");
    try {
      const res = await fetch("/api/orders/history", { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not load your orders.");
      setOrders(data.orders ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void loadHistory(); }, [token]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => { if (event.key === "Escape" && !saving) onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, saving]);
  function beginReview(order: HistoryOrder) {
    setEditing(order.order_id); setRating(order.review?.rating ?? 0);
    setReviewText(order.review?.text ?? ""); setSaveError("");
  }
  async function submitReview(orderId: string) {
    if (!rating || saving) return;
    setSaving(true); setSaveError("");
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/review`, {
        method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ rating, text: reviewText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Review could not be saved.");
      setOrders((prev) => prev.map((o) => o.order_id === orderId ? { ...o, review: data.review } : o));
      setEditing(null);
    } catch (e) { setSaveError(e instanceof Error ? e.message : "Could not save your review."); }
    finally { setSaving(false); }
  }

  const reviewable = orders.filter((o) => o.status === "DELIVERED" && !o.review).length;
  const rated = orders.filter((o) => o.review).length;
  const shown = orders.filter((o) => filter === "all" || (filter === "review" ? o.status === "DELIVERED" && !o.review : !!o.review));

  return <div className="fixed inset-0 z-50 modal-overlay backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
    <section role="dialog" aria-modal="true" aria-label="Order history and reviews" className="history-dialog">
      <header className="history-header">
        <div className="heading-with-icon"><span className="section-icon green"><History size={21}/></span><div><h2>Orders & reviews</h2><p>Your 10 most recent orders</p></div></div>
        <button className="icon-button" aria-label="Close order history" disabled={saving} onClick={onClose}><X size={22}/></button>
      </header>
      <div className="history-tabs">
        <button className={filter === "all" ? "selected" : ""} onClick={() => setFilter("all")}>All orders <span>{orders.length}</span></button>
        <button className={filter === "review" ? "selected" : ""} onClick={() => setFilter("review")}>To review <span>{reviewable}</span></button>
        <button className={filter === "rated" ? "selected" : ""} onClick={() => setFilter("rated")}>Reviewed <span>{rated}</span></button>
      </div>
      <div className="history-scroll">
        {loading ? <div className="explorer-empty"><Loader2 className="animate-spin" size={25}/><strong>Loading your orders…</strong></div>
          : error ? <div className="explorer-empty"><Package size={29}/><strong>Could not load history</strong><p>{error}</p><button className="secondary-button" onClick={loadHistory}>Try again</button></div>
          : shown.length === 0 ? <div className="explorer-empty"><MessageSquare size={29}/><strong>{filter === "review" ? "You're all caught up" : filter === "rated" ? "No reviews yet" : "No orders yet"}</strong><p>{filter === "all" ? "Your confirmed orders will appear here." : "You can leave a review once an order has been delivered."}</p></div>
          : shown.map((order) => <article className="history-card" key={order.order_id}>
            <div className="history-card-top">
              <FoodVisual className="history-photo" cuisine={order.restaurant.cuisine}/>
              <div className="history-restaurant"><h3>{order.restaurant.name}</h3><p>{order.restaurant.cuisine} · {order.restaurant.city}</p><small>{orderDate(order.placed_at)} · {order.order_id}</small></div>
              <div className="history-price"><strong>{inr(order.total)}</strong><span className={`history-status ${order.status === "DELIVERED" ? "delivered" : order.status === "CANCELLED" ? "cancelled" : "active"}`}>{order.status === "DELIVERED" ? <CheckCircle2 size={13}/> : order.status === "CANCELLED" ? <X size={13}/> : <Clock size={13}/>} {statusText[order.status] ?? order.status}</span></div>
            </div>
            <div className="history-items">{order.items.map((item, idx) => <span key={idx}>{item.quantity}× {item.name}</span>)}</div>
            {editing === order.order_id ? <form className="review-editor" onSubmit={(e) => { e.preventDefault(); void submitReview(order.order_id); }}>
              <strong>How was your order?</strong>
              <div className="review-stars" role="group" aria-label="Choose a rating">
                {[1,2,3,4,5].map((n) => <button key={n} type="button" aria-label={`Rate ${n} out of 5`} aria-pressed={rating === n} disabled={saving} onClick={() => setRating(n)}><Star size={27} fill={n <= rating ? "currentColor" : "none"} className={n <= rating ? "filled-star" : ""}/></button>)}
                <span>{rating ? labels[rating-1] : "Select a rating"}</span>
              </div>
              <label className="review-input-label" htmlFor={`review-${order.order_id}`}>Your review (optional)</label>
              <textarea id={`review-${order.order_id}`} rows={3} maxLength={500} value={reviewText} disabled={saving} onChange={(e) => setReviewText(e.target.value)} placeholder="Tell us about the food and delivery…"/>
              <div className="review-actions"><span>{reviewText.length}/500</span><button type="button" disabled={saving} className="secondary-button" onClick={() => setEditing(null)}>Cancel</button><button type="submit" className="primary-button" disabled={!rating || saving}>{saving ? <Loader2 size={15} className="animate-spin"/> : <Star size={15}/>} Save review</button></div>
              {saveError && <div className="notice" role="alert">{saveError}</div>}
            </form> : order.review ? <div className="review-display"><div><span className="saved-stars" aria-label={`${order.review.rating} out of 5 stars`}>{[1,2,3,4,5].map(n=><Star key={n} size={15} fill={n<=order.review!.rating ? "currentColor" : "none"}/>)}</span><div><strong>Your review</strong>{order.review.text && <p>{order.review.text}</p>}</div></div><button className="text-button" onClick={()=>beginReview(order)}>Edit review</button></div>
              : order.status === "DELIVERED" ? <div className="history-bottom"><span>How was the food?</span><button className="secondary-button" onClick={()=>beginReview(order)}><Star size={15}/> Rate order</button></div>
              : order.status !== "CANCELLED" ? <div className="history-bottom"><span>Reviews unlock after delivery.</span><button className="secondary-button" onClick={()=>onTrack(order.order_id)}><Truck size={15}/> Track order <ArrowRight size={14}/></button></div> : null}
          </article>)}
      </div>
      <footer className="history-footer"><span>Reviews are private to your account and editable.</span><button className="text-button" onClick={loadHistory} disabled={loading || saving}>Refresh orders</button></footer>
    </section>
  </div>;
}
