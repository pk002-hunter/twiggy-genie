"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Send,
  ShoppingBag,
  Sparkles,
  ShieldCheck,
  Terminal,
  Compass,
  User as UserIcon,
  LogOut,
  Plus,
  Minus,
  Trash2,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  CloudRain,
  Mic,
  MicOff,
  RotateCcw,
  XCircle,
  Truck,
} from "lucide-react";
import { AuthScreen, UserProfile } from "@/components/AuthScreen";
import { ProfileModal } from "@/components/ProfileModal";
import { McpModal } from "@/components/McpModal";
import { ExplorerModal } from "@/components/ExplorerModal";

interface ToolTraceItem {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  ok?: boolean;
  durationMs?: number;
  summary?: string;
  guardrail?: string;
  result?: unknown;
}

interface ChatMsg {
  id: string;
  role: "user" | "assistant" | "system_event";
  content: string;
  toolTrace?: ToolTraceItem[];
  engine?: string;
  hasPendingConfirmation?: boolean;
  requiresHighValue?: boolean;
}

interface CartState {
  empty: boolean;
  restaurant: {
    restaurant_id: string;
    name: string;
    city: string;
    is_open: boolean;
  } | null;
  items: Array<{
    dish_id: string;
    name: string;
    veg_type: string;
    jain_friendly: boolean;
    spice_level: number;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number;
  requires_high_value_confirm: boolean;
  within_budget: boolean;
  user_budget: number;
}

interface OrderState {
  order_id: string;
  status: string;
  restaurant: { name: string; cuisine: string };
  items: Array<{ dish_id: string; name: string; quantity: number; line_total: number }>;
  total: number;
  estimated_eta_minutes: number;
  placed_at: string;
}

interface SuggestionData {
  context: {
    label: string;
    city: string;
    weatherSummary: string;
    recommendedCuisines: string[];
    prompts: string[];
  };
  preferences: {
    total_past_orders: number;
    favorite_restaurants: Array<{ id: string; name: string }>;
    usual_dishes: Array<{ id: string; name: string; restaurantName: string }>;
  } | null;
}

const ORDER_STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

function renderFormattedText(text: string) {
  const lines = text.split("\n");
  return lines.map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <p key={i} className={line.trim() === "" ? "h-2" : "leading-relaxed"}>
        {parts.map((part, j) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return (
              <strong key={j} className="font-semibold text-slate-900">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith("`") && part.endsWith("`")) {
            return (
              <code
                key={j}
                className="px-1.5 py-0.5 rounded bg-slate-100 text-orange-700 font-mono text-xs"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <React.Fragment key={j}>{part}</React.Fragment>;
        })}
      </p>
    );
  });
}

export default function TwiggyGeniePage() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);

  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const [cart, setCart] = useState<CartState | null>(null);
  const [orders, setOrders] = useState<OrderState[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionData | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(true);

  const [showProfile, setShowProfile] = useState(false);
  const [showMcp, setShowMcp] = useState(false);
  const [showExplorer, setShowExplorer] = useState(false);
  const [expandedTrace, setExpandedTrace] = useState<Record<string, boolean>>({});
  const [listening, setListening] = useState(false);
  const [cartConfirmPreview, setCartConfirmPreview] = useState<{
    confirmation_id: string;
    total: number;
    requires_high_value_confirm: boolean;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Restore session
  useEffect(() => {
    fetch("/health")
      .then((r) => r.json())
      .then((h) => setGeminiConfigured(Boolean(h.geminiConfigured)))
      .catch(() => {});

    const saved = localStorage.getItem("twiggy_token");
    if (!saved) {
      setBooting(false);
      return;
    }
    fetch("/api/profile", { headers: { Authorization: `Bearer ${saved}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.user) {
          setToken(saved);
          setUser(data.user);
        } else {
          localStorage.removeItem("twiggy_token");
        }
      })
      .finally(() => setBooting(false));
  }, []);

  async function refreshWorkspaceData(authToken: string) {
    const headers = { Authorization: `Bearer ${authToken}` };
    const [cartRes, ordersRes, sugRes] = await Promise.all([
      fetch("/api/cart", { headers }),
      fetch("/api/orders", { headers }),
      fetch("/api/suggestions", { headers }),
    ]);
    if (cartRes.ok) setCart(await cartRes.json());
    if (ordersRes.ok) {
      const o = await ordersRes.json();
      setOrders(o.orders ?? []);
    }
    if (sugRes.ok) setSuggestions(await sugRes.json());
  }

  useEffect(() => {
    if (!token) return;
    refreshWorkspaceData(token);

    // G3 Live Order Tracking SSE
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.type === "order_status") {
          refreshWorkspaceData(token);
          setMessages((prev) => [
            ...prev,
            {
              id: `sse_${Date.now()}_${Math.random()}`,
              role: "system_event",
              content: `Order ${data.orderId} (${data.restaurantName}) updated to ${data.status}`,
            },
          ]);
        }
      } catch {
        // ignore parse errors
      }
    };
    return () => es.close();
  }, [token]);

  function handleAuthenticated(newToken: string, newUser: UserProfile) {
    localStorage.setItem("twiggy_token", newToken);
    setToken(newToken);
    setUser(newUser);
    setMessages([]);
    setSessionId(undefined);
  }

  function handleLogout() {
    localStorage.removeItem("twiggy_token");
    setToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setMessages([]);
    setSessionId(undefined);
  }

  async function sendChat(text: string) {
    const trimmed = text.trim();
    if (!trimmed || !token || sending) return;

    setInput("");
    setSending(true);
    setCartConfirmPreview(null);

    const userMsgId = `u_${Date.now()}`;
    const botMsgId = `a_${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: trimmed },
      { id: botMsgId, role: "assistant", content: "", toolTrace: [] },
    ]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ sessionId, message: trimmed, stream: true }),
      });

      if (!res.body) throw new Error("No response stream");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const lines = frame.split("\n");
          let eventType = "message";
          let dataRaw = "";
          for (const line of lines) {
            if (line.startsWith("event:")) eventType = line.slice(6).trim();
            if (line.startsWith("data:")) dataRaw += line.slice(5).trim();
          }
          if (!dataRaw) continue;
          const payload = JSON.parse(dataRaw);

          if (eventType === "session" && payload.sessionId) {
            setSessionId(payload.sessionId);
          } else if (eventType === "tool_call") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botMsgId
                  ? {
                      ...m,
                      toolTrace: [
                        ...(m.toolTrace ?? []),
                        { id: payload.id, tool: payload.tool, args: payload.args },
                      ],
                    }
                  : m
              )
            );
          } else if (eventType === "tool_result") {
            const isPreview = payload.tool === "preview_order" && payload.ok;
            const requiresHighVal = Boolean(
              isPreview && payload.result?.requires_high_value_confirm
            );
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botMsgId
                  ? {
                      ...m,
                      hasPendingConfirmation: isPreview
                        ? true
                        : payload.tool === "place_order" && payload.ok
                          ? false
                          : m.hasPendingConfirmation,
                      requiresHighValue: isPreview ? requiresHighVal : m.requiresHighValue,
                      toolTrace: (m.toolTrace ?? []).map((t) =>
                        t.id === payload.id ? { ...t, ...payload } : t
                      ),
                    }
                  : m
              )
            );
          } else if (eventType === "text_delta") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botMsgId ? { ...m, content: m.content + (payload.text ?? "") } : m
              )
            );
          } else if (eventType === "cart_update") {
            setCart(payload);
          } else if (eventType === "done") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botMsgId
                  ? {
                      ...m,
                      content: payload.reply || m.content,
                      engine: payload.engine,
                    }
                  : m
              )
            );
            refreshWorkspaceData(token);
          } else if (eventType === "error") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botMsgId
                  ? { ...m, content: `Error: ${payload.message || "Agent failed"}` }
                  : m
              )
            );
          }
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botMsgId
            ? { ...m, content: `Connection error: ${err instanceof Error ? err.message : "Failed"}` }
            : m
        )
      );
    } finally {
      setSending(false);
    }
  }

  async function updateCartQty(dishId: string, quantity: number) {
    if (!token) return;
    const res = await fetch("/api/cart/items", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        dish_id: dishId,
        quantity,
        mode: quantity <= 0 ? "remove" : "set",
      }),
    });
    if (res.ok) {
      setCart(await res.json());
      setCartConfirmPreview(null);
    }
  }

  async function handleManualPreview() {
    if (!token) return;
    const res = await fetch("/api/orders/preview", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (res.ok) {
      setCartConfirmPreview({
        confirmation_id: data.confirmation_id,
        total: data.total,
        requires_high_value_confirm: data.requires_high_value_confirm,
      });
    }
  }

  async function handleManualPlace() {
    if (!token || !cartConfirmPreview) return;
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        confirmation_id: cartConfirmPreview.confirmation_id,
        high_value_confirmed: cartConfirmPreview.requires_high_value_confirm,
      }),
    });
    if (res.ok) {
      setCartConfirmPreview(null);
      refreshWorkspaceData(token);
    }
  }

  async function handleCancelOrder(orderId: string) {
    if (!token) return;
    await fetch(`/api/orders/${orderId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    refreshWorkspaceData(token);
  }

  function startVoiceInput() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = "en-IN";
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript;
      if (transcript) {
        setInput(transcript);
      }
    };
    rec.onend = () => setListening(false);
    rec.start();
  }

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!token || !user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const activeOrders = orders.filter((o) => !["DELIVERED", "CANCELLED"].includes(o.status));
  const recentOrder = orders[0];

  const quickPrompts = [
    "Order something spicy under ₹300 that arrives in 30 minutes",
    "Kuch chatpata aur light dinner bhejo under ₹250",
    ...(suggestions?.preferences?.usual_dishes?.[0]
      ? [
          `Order my usual ${suggestions.preferences.usual_dishes[0].name} from ${suggestions.preferences.usual_dishes[0].restaurantName}`,
        ]
      : []),
    ...(suggestions?.context.prompts.slice(0, 1) ?? []),
    "Order 10 paneer biryanis for the office",
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 lg:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 flex items-center justify-center text-white font-black shadow-sm">
              T
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-slate-900 tracking-tight">Twiggy Genie</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" /> MCP Guardrails Active
                </span>
              </div>
              {suggestions && (
                <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                  <CloudRain className="w-3 h-3 text-sky-500" />
                  <span>
                    {suggestions.context.city} • {suggestions.context.weatherSummary} •{" "}
                    {suggestions.context.label}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setShowExplorer(true)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5 text-orange-600" /> Explore Menu
            </button>
            <button
              onClick={() => setShowMcp(true)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
            >
              <Terminal className="w-3.5 h-3.5 text-indigo-600" /> MCP Connect
            </button>
            <button
              onClick={() => setShowProfile(true)}
              className="px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 border border-orange-200 text-xs font-semibold text-orange-800 flex items-center gap-1.5"
            >
              <UserIcon className="w-3.5 h-3.5" />
              <span className="uppercase">{user.diet}</span>
              {user.allergens.length > 0 && (
                <span className="text-red-600">• No {user.allergens.join(", ")}</span>
              )}
              <span>• ₹{user.defaultBudget}</span>
            </button>
            <button
              onClick={() => {
                setSessionId(undefined);
                setMessages([]);
              }}
              title="New Chat"
              className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              onClick={handleLogout}
              title="Log Out"
              className="p-2 rounded-xl border border-slate-200 hover:bg-red-50 hover:text-red-600 text-slate-600"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {!geminiConfigured && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-center text-xs text-amber-800">
          Running in <strong>Local Fallback Mode</strong> (same MCP tools & guardrails). Add{" "}
          <code>GEMINI_API_KEY</code> to <code>.env</code> and restart for live Gemini LLM reasoning.
        </div>
      )}

      {/* Main Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 lg:p-6 grid lg:grid-cols-12 gap-6 min-h-0">
        {/* Left/Center: Genie Streaming Chat */}
        <section className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col h-[calc(100vh-130px)] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-orange-600" />
              <span className="text-sm font-bold text-slate-900">Genie Ordering Assistant</span>
            </div>
            <span className="text-[11px] text-slate-500">
              Delivering to: <strong>{user.address}</strong>
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && (
              <div className="max-w-xl mx-auto py-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-orange-100 text-orange-600 flex items-center justify-center mx-auto">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-bold text-slate-900">
                  Namaste {user.name.split(" ")[0]}! Kya khane ka mann hai?
                </h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Ask in English or Hinglish. Genie searches {user.city}&apos;s menus over MCP,
                  blocks allergens ({user.allergens.join(", ") || "none"}), respects your{" "}
                  <strong>{user.diet}</strong> diet, and always previews before ordering.
                </p>
                <div className="flex flex-wrap gap-2 justify-center pt-2">
                  {quickPrompts.map((p, idx) => (
                    <button
                      key={idx}
                      onClick={() => sendChat(p)}
                      className="text-left text-xs px-3 py-2 rounded-xl border border-slate-200 hover:border-orange-400 hover:bg-orange-50/60 text-slate-700 transition"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => {
              if (m.role === "system_event") {
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-center gap-1.5 text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full py-1 px-3 w-fit mx-auto"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    <span>{m.content}</span>
                  </div>
                );
              }

              const isUser = m.role === "user";
              return (
                <div key={m.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                      isUser
                        ? "bg-orange-600 text-white"
                        : "bg-slate-50 border border-slate-200 text-slate-800 space-y-2.5"
                    }`}
                  >
                    {/* Visible MCP Tool Trace */}
                    {!isUser && m.toolTrace && m.toolTrace.length > 0 && (
                      <div className="space-y-1.5 pb-1">
                        {m.toolTrace.map((t) => {
                          const isOpen = Boolean(expandedTrace[t.id]);
                          return (
                            <div
                              key={t.id}
                              className={`rounded-xl border text-xs ${
                                t.ok === false
                                  ? "bg-red-50/80 border-red-200"
                                  : "bg-white border-slate-200"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedTrace((prev) => ({ ...prev, [t.id]: !isOpen }))
                                }
                                className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {isOpen ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  )}
                                  <code className="font-mono font-semibold text-indigo-700">
                                    {t.tool}
                                  </code>
                                  {t.guardrail && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                        t.guardrail.startsWith("blocked")
                                          ? "bg-red-100 text-red-700"
                                          : "bg-emerald-100 text-emerald-700"
                                      }`}
                                    >
                                      {t.guardrail}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] text-slate-400 shrink-0">
                                  {t.durationMs !== undefined ? `${t.durationMs}ms` : "running..."}
                                </span>
                              </button>
                              {isOpen && (
                                <div className="px-3 pb-2.5 pt-1 border-t border-slate-100 space-y-1 font-mono text-[11px] text-slate-600 overflow-x-auto">
                                  <div>
                                    <span className="text-slate-400">args:</span>{" "}
                                    {JSON.stringify(t.args)}
                                  </div>
                                  {t.result !== undefined && (
                                    <pre className="max-h-40 overflow-y-auto bg-slate-50 p-2 rounded-lg text-[10px]">
                                      {JSON.stringify(t.result, null, 2)}
                                    </pre>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Message Body */}
                    <div className="space-y-1">
                      {m.content ? (
                        isUser ? (
                          <p>{m.content}</p>
                        ) : (
                          renderFormattedText(m.content)
                        )
                      ) : (
                        <span className="text-xs text-slate-400 animate-pulse">
                          Thinking & calling MCP tools...
                        </span>
                      )}
                    </div>

                    {/* 1-Click Confirm CTA if preview_order succeeded */}
                    {!isUser && m.hasPendingConfirmation && (
                      <div className="pt-1 flex flex-wrap gap-2">
                        <button
                          disabled={sending}
                          onClick={() =>
                            sendChat(
                              m.requiresHighValue
                                ? "Yes, I confirm placing this high-value order above ₹2000"
                                : "Yes, confirm and place the order"
                            )
                          }
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {m.requiresHighValue ? "Confirm High-Value Order" : "Yes, Place Order"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          {/* Chat Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendChat(input);
            }}
            className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
          >
            <button
              type="button"
              onClick={startVoiceInput}
              title="Voice Input"
              className={`p-2.5 rounded-xl border transition ${
                listening
                  ? "bg-red-50 border-red-300 text-red-600 animate-pulse"
                  : "border-slate-200 text-slate-500 hover:bg-slate-50"
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Try "spicy veg under 300 in 30 mins" or "make it two"...'
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-1.5 transition"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        </section>

        {/* Right Sidebar: Live Cart & Live Order Tracker */}
        <aside className="lg:col-span-4 space-y-5">
          {/* Live Cart Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-orange-600" />
                <h3 className="font-bold text-sm text-slate-900">Live Cart</h3>
              </div>
              {cart && !cart.empty && (
                <span className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> ~{cart.estimated_eta_minutes}m
                </span>
              )}
            </div>

            {!cart || cart.empty ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Your cart is empty. Ask Genie or explore menus to add dishes!
              </div>
            ) : (
              <>
                <div className="text-xs font-semibold text-orange-700 bg-orange-50 px-2.5 py-1.5 rounded-lg">
                  {cart.restaurant?.name} ({cart.restaurant?.city})
                </div>

                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {cart.items.map((item) => (
                    <div
                      key={item.dish_id}
                      className="flex items-center justify-between gap-2 text-xs border-b border-slate-100 pb-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate">{item.name}</div>
                        <div className="text-slate-500">₹{item.unit_price} each</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => updateCartQty(item.dish_id, item.quantity - 1)}
                          className="p-1 rounded-md border border-slate-200 hover:bg-slate-100"
                        >
                          {item.quantity === 1 ? (
                            <Trash2 className="w-3 h-3 text-red-500" />
                          ) : (
                            <Minus className="w-3 h-3" />
                          )}
                        </button>
                        <span className="w-5 text-center font-bold">{item.quantity}</span>
                        <button
                          onClick={() => updateCartQty(item.dish_id, item.quantity + 1)}
                          className="p-1 rounded-md border border-slate-200 hover:bg-slate-100"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <span className="w-12 text-right font-semibold">₹{item.line_total}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-1 space-y-1 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>₹{cart.subtotal}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivery Fee</span>
                    <span>{cart.delivery_fee === 0 ? "FREE" : `₹${cart.delivery_fee}`}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm text-slate-900 pt-1 border-t border-slate-100">
                    <span>Total</span>
                    <span>₹{cart.total}</span>
                  </div>
                </div>

                {cart.requires_high_value_confirm && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-start gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>High-value order (&gt; ₹2,000) requires extra confirmation.</span>
                  </div>
                )}

                {!cartConfirmPreview ? (
                  <button
                    onClick={handleManualPreview}
                    className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
                  >
                    Preview Order
                  </button>
                ) : (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                    <div className="text-[11px] text-emerald-900 font-medium">
                      Confirmation ID: <code>{cartConfirmPreview.confirmation_id}</code>
                    </div>
                    <button
                      onClick={handleManualPlace}
                      className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      {cartConfirmPreview.requires_high_value_confirm
                        ? `Confirm High-Value ₹${cartConfirmPreview.total} & Order`
                        : `Confirm ₹${cartConfirmPreview.total} & Place Order`}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Live Order Tracker (G3) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-emerald-600" />
                <h3 className="font-bold text-sm text-slate-900">Live Order Tracker</h3>
              </div>
              {activeOrders.length > 0 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 animate-pulse">
                  LIVE SSE
                </span>
              )}
            </div>

            {!recentOrder ? (
              <div className="py-6 text-center text-xs text-slate-400">
                No orders yet. Confirm a cart to watch live status updates!
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{recentOrder.restaurant.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono">{recentOrder.order_id}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-slate-900">₹{recentOrder.total}</div>
                    <div className="text-[11px] text-slate-500">
                      ETA {recentOrder.estimated_eta_minutes}m
                    </div>
                  </div>
                </div>

                {recentOrder.status === "CANCELLED" ? (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-1.5">
                    <XCircle className="w-4 h-4" /> Order Cancelled
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {ORDER_STEPS.map((step, idx) => {
                      const currentIdx = ORDER_STEPS.indexOf(recentOrder.status);
                      const done = idx <= currentIdx;
                      const current = idx === currentIdx && recentOrder.status !== "DELIVERED";
                      return (
                        <div key={step} className="flex items-center gap-2 text-xs">
                          <span
                            className={`w-2.5 h-2.5 rounded-full ${
                              current
                                ? "bg-orange-500 animate-ping"
                                : done
                                  ? "bg-emerald-500"
                                  : "bg-slate-200"
                            }`}
                          />
                          <span
                            className={
                              done ? "font-semibold text-slate-900" : "text-slate-400"
                            }
                          >
                            {step.replace(/_/g, " ")}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {["PLACED", "ACCEPTED", "PREPARING"].includes(recentOrder.status) && (
                  <button
                    onClick={() => handleCancelOrder(recentOrder.order_id)}
                    className="w-full py-1.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold"
                  >
                    Cancel Order
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>
      </main>

      {showProfile && (
        <ProfileModal
          token={token}
          user={user}
          onClose={() => setShowProfile(false)}
          onUpdated={(u) => {
            setUser(u);
            refreshWorkspaceData(token);
          }}
        />
      )}
      {showMcp && <McpModal token={token} onClose={() => setShowMcp(false)} />}
      {showExplorer && (
        <ExplorerModal
          token={token}
          city={user.city}
          onClose={() => setShowExplorer(false)}
          onCartChanged={() => refreshWorkspaceData(token)}
        />
      )}
    </div>
  );
}
