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
  ArrowUpRight,
  ArrowRight,
  MapPin,
  Leaf,
  Wallet,
  Volume2,
  VolumeX,
  MessageCircle,
  Utensils,
  Flame,
  History,
  Loader2,
  Settings,
  Activity,
  FlaskConical,
  Users,
} from "lucide-react";
import { AuthScreen, UserProfile } from "@/components/AuthScreen";
import { ProfileModal } from "@/components/ProfileModal";
import { McpModal } from "@/components/McpModal";
import { ExplorerModal } from "@/components/ExplorerModal";
import { OrderHistoryModal } from "@/components/OrderHistoryModal";
import { ObservabilityModal } from "@/components/ObservabilityModal";
import { EvaluatorPlayground } from "@/components/EvaluatorPlayground";
import { GroupOrderModal } from "@/components/GroupOrderModal";
import { ExecutionTrace, type ToolTraceItem } from "@/components/ExecutionTrace";

import { toRomanHinglish } from "@/lib/hinglish";
import {
  dedupeOverlapTranscript,
  pickBestSpeechAlternative,
  pickModernVoice,
  prepareSpeechText,
  rankModernVoices,
} from "@/lib/voice";

interface ChatMsg {
  id: string;
  role: "user" | "assistant" | "system_event";
  content: string;
  toolTrace?: ToolTraceItem[];
  engine?: string;
  latencyMs?: number;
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
    nutrition?: {
      calories: number;
      protein_g: number;
      carbs_g: number;
      fat_g: number;
      health_score: number;
      tags: string[];
    };
  }>;
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number;
  requires_high_value_confirm: boolean;
  within_budget: boolean;
  user_budget: number;
  nutrition_totals?: {
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g: number;
    sugar_g: number;
    sodium_mg: number;
    avg_health_score: number;
  };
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
const ORDER_LABELS = ["Order placed", "Accepted", "Preparing your food", "Out for delivery", "Delivered"];
const DIET_LABELS: Record<UserProfile["diet"], string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" };
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
const statusLabel = (status: string) => ORDER_LABELS[ORDER_STEPS.indexOf(status)] ?? status.toLowerCase().replace(/_/g, " ");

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
  const [showHistory, setShowHistory] = useState(false);
  const [showObservability, setShowObservability] = useState(false);
  const [showPlayground, setShowPlayground] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [micEngine, setMicEngine] = useState<"live" | "ai">("live");
  const [voiceMode, setVoiceMode] = useState<"hinglish" | "en">("hinglish");
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState("auto");
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const keepListeningRef = useRef(false);
  const finalizedTranscriptRef = useRef("");
  const pendingInterimRef = useRef("");
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [orderStream, setOrderStream] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [cartBusy, setCartBusy] = useState(false);
  const [cartNotice, setCartNotice] = useState("");
  const [cartConfirmPreview, setCartConfirmPreview] = useState<{
    confirmation_id: string;
    total: number;
    requires_high_value_confirm: boolean;
    expires_at: string;
    delivery_address: string;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const syncVoices = () => setVoices(window.speechSynthesis.getVoices());
    syncVoices();
    window.speechSynthesis.addEventListener("voiceschanged", syncVoices);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", syncVoices);
  }, []);

  useEffect(() => {
    return () => {
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
      keepListeningRef.current = false;
      recognitionRef.current?.stop();
      mediaRecorderRef.current?.stop();
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Restore session
  useEffect(() => {
    fetch("/health")
      .then((r) => r.json())
      .then((h) => setGeminiConfigured(Boolean(h.geminiConfigured)))
      .catch(() => {});

    const saved = sessionStorage.getItem("twiggy_token");
    localStorage.removeItem("twiggy_token");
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
          sessionStorage.removeItem("twiggy_token");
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
    refreshWorkspaceData(token).catch(() => setCartNotice("Could not load your workspace. Please refresh."));

    // G3 Live Order Tracking SSE
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    const onMessage = (payload: string) => {
      try {
        const data = JSON.parse(payload);
        if (data.type === "order_status") {
          refreshWorkspaceData(token).catch(() => {});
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
    async function connect() {
      try {
        const response = await fetch("/api/orders/stream", { headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" }, signal: controller.signal, cache: "no-store" });
        if (response.status === 401) return;
        if (!response.ok || !response.body) throw new Error("Stream unavailable");
        setOrderStream(true);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let index: number;
          while ((index = buffer.indexOf("\n\n")) !== -1) {
            const event = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            const data = event.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
            if (data) onMessage(data);
          }
        }
      } catch { /* retry after transient disconnect */ }
      finally {
        if (!controller.signal.aborted) {
          setOrderStream(false);
          retry = setTimeout(connect, 3000);
        }
      }
    }
    void connect();
    return () => { controller.abort(); if (retry) clearTimeout(retry); setOrderStream(false); };
  }, [token]);

  function handleAuthenticated(newToken: string, newUser: UserProfile) {
    sessionStorage.setItem("twiggy_token", newToken);
    setToken(newToken);
    setUser(newUser);
    setMessages([]);
    setSessionId(undefined);
  }

  function handleLogout() {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    if (token) void fetch("/api/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {});
    sessionStorage.removeItem("twiggy_token");
    localStorage.removeItem("twiggy_token");
    setToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setMessages([]);
    setSessionId(undefined);
    setSuggestions(null);
    setCartConfirmPreview(null);
    setCartNotice("");
  }

  async function sendChat(text: string) {
    const trimmed = text.trim();
    if (!trimmed || !token || sending || cartBusy) return;

    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    keepListeningRef.current = false;
    finalizedTranscriptRef.current = "";
    pendingInterimRef.current = "";
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
      setListening(false);
    }
    setInput("");
    setSending(true);
    setCartConfirmPreview(null);
    setCartNotice("");

    const userMsgId = `u_${Date.now()}`;
    const botMsgId = `a_${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev.map((m) => ({ ...m, hasPendingConfirmation: false })),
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

      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.message || `Request failed (${res.status})`);
      }
      if (!res.body) throw new Error("No response stream");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let streamFinished = false;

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
                        : ["place_order", "add_to_cart"].includes(payload.tool) && payload.ok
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
            streamFinished = true;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botMsgId
                  ? {
                      ...m,
                      content: payload.reply || m.content,
                      engine: payload.engine,
                      latencyMs: payload.latencyMs,
                    }
                  : m
              )
            );
            if (autoSpeak && payload.reply) {
              speakText(String(payload.reply), botMsgId);
            }
            refreshWorkspaceData(token).catch(() => {});
          } else if (eventType === "error") {
            streamFinished = true;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botMsgId
                  ? { ...m, hasPendingConfirmation: false, content: `Error: ${payload.message || "Agent failed"}` }
                  : m
              )
            );
          }
        }
      }
      if (!streamFinished) throw new Error("The response ended before completion. Review the cart and order history before retrying.");
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botMsgId
            ? { ...m, hasPendingConfirmation: false, content: `Connection error: ${err instanceof Error ? err.message : "Failed"}` }
            : m
        )
      );
    } finally {
      setSending(false);
    }
  }

  async function updateCartQty(dishId: string, quantity: number) {
    if (!token || sending || cartBusy) return;
    setCartBusy(true);
    setCartNotice("");
    try {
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
      setMessages((prev) => prev.map((m) => ({ ...m, hasPendingConfirmation: false })));
    } else {
      const data = await res.json();
      setCartNotice(data.message || "Unable to update cart.");
    }
    } catch { setCartNotice("Could not update cart. Try again."); }
    finally { setCartBusy(false); }
  }

  async function handleManualPreview() {
    if (!token || sending || cartBusy) return;
    setCartBusy(true);
    setCartNotice("");
    try {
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
        expires_at: data.expires_at,
        delivery_address: data.delivery_address,
      });
      setMessages((prev) => prev.map((m) => ({ ...m, hasPendingConfirmation: false })));
    } else {
      setCartNotice(data.message || "Unable to preview order.");
    }
    } catch { setCartNotice("Could not preview order. Try again."); }
    finally { setCartBusy(false); }
  }

  async function handleManualPlace() {
    if (!token || !cartConfirmPreview || sending || cartBusy) return;
    if (Date.parse(cartConfirmPreview.expires_at) <= Date.now()) {
      setCartNotice("This preview expired. Generate a new one before placing your order.");
      setCartConfirmPreview(null);
      return;
    }
    setCartBusy(true);
    setCartNotice("");
    try {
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
      await refreshWorkspaceData(token);
      setMessages((prev) => prev.map((m) => ({ ...m, hasPendingConfirmation: false })));
    } else {
      const data = await res.json();
      setCartNotice(data.message || "Could not place order.");
      setCartConfirmPreview(null);
    }
    } catch { setCartNotice("Could not verify checkout. Refresh your orders before retrying."); }
    finally { setCartBusy(false); }
  }

  async function handleCancelOrder(orderId: string) {
    if (!token || cartBusy || sending) return;
    setCartBusy(true);
    setCartNotice("");
    try {
    const res = await fetch(`/api/orders/${orderId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await res.json();
      setCartNotice(data.message || "Unable to cancel order.");
    }
    await refreshWorkspaceData(token);
    } catch { setCartNotice("Could not cancel order. Try again."); }
    finally { setCartBusy(false); }
  }

  function stopVoiceInput() {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    keepListeningRef.current = false;
    if (pendingInterimRef.current) {
      finalizedTranscriptRef.current = dedupeOverlapTranscript(
        finalizedTranscriptRef.current,
        pendingInterimRef.current
      );
      pendingInterimRef.current = "";
      setInput(finalizedTranscriptRef.current);
    }
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    } else {
      setListening(false);
    }
  }

  async function startAiMicCapture() {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setCartNotice("Microphone recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "";
      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        setListening(false);
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        if (!chunks.length || !token) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (blob.size < 400) return;
        setTranscribing(true);
        try {
          const form = new FormData();
          form.append("audio", blob, "voice.webm");
          form.append("mode", voiceMode);
          const res = await fetch("/api/voice/transcribe", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            body: form,
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || "Audio transcription failed.");
          if (data.transcript) {
            setInput((prev) => dedupeOverlapTranscript(prev, data.transcript));
          } else {
            setCartNotice("Could not hear words clearly. Try speaking closer to the mic.");
          }
        } catch (err) {
          setCartNotice(err instanceof Error ? err.message : "Could not transcribe voice clip.");
        } finally {
          setTranscribing(false);
        }
      };
      setListening(true);
      recorder.start(250);
    } catch {
      setListening(false);
      setCartNotice("Microphone permission denied.");
    }
  }

  function startLiveRecognitionSession(
    SpeechRec: new () => {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      maxAlternatives?: number;
      onresult: (e: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; length: number; [k: number]: { transcript: string; confidence?: number } }>;
      }) => void;
      onerror: (e: { error?: string }) => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    }
  ) {
    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    recognitionRef.current = rec;

    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const resultItem = e.results[i];
        const alts: Array<{ transcript: string; confidence?: number }> = [];
        for (let a = 0; a < Math.min(resultItem.length ?? 1, 3); a++) {
          if (resultItem[a]?.transcript) alts.push(resultItem[a]);
        }
        const rawSegment = pickBestSpeechAlternative(alts);
        const segment = toRomanHinglish(rawSegment);
        if (!segment) continue;
        if (resultItem.isFinal) {
          finalizedTranscriptRef.current = dedupeOverlapTranscript(finalizedTranscriptRef.current, segment);
          pendingInterimRef.current = "";
        } else {
          interim = [interim, segment].filter(Boolean).join(" ");
        }
      }
      pendingInterimRef.current = interim;
      const combined = interim
        ? dedupeOverlapTranscript(finalizedTranscriptRef.current, interim)
        : finalizedTranscriptRef.current;
      setInput(combined);
    };

    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        keepListeningRef.current = false;
        recognitionRef.current = null;
        setListening(false);
        setCartNotice("Microphone permission denied.");
        return;
      }
      if (e.error === "network") {
        keepListeningRef.current = false;
        recognitionRef.current = null;
        setListening(false);
        setMicEngine("ai");
        void startAiMicCapture();
      }
    };

    rec.onend = () => {
      if (pendingInterimRef.current) {
        finalizedTranscriptRef.current = dedupeOverlapTranscript(
          finalizedTranscriptRef.current,
          pendingInterimRef.current
        );
        pendingInterimRef.current = "";
        setInput(finalizedTranscriptRef.current);
      }
      recognitionRef.current = null;
      if (keepListeningRef.current) {
        restartTimerRef.current = setTimeout(() => {
          if (keepListeningRef.current) startLiveRecognitionSession(SpeechRec);
        }, 120);
        return;
      }
      setListening(false);
    };

    try {
      rec.start();
    } catch {
      keepListeningRef.current = false;
      recognitionRef.current = null;
      setListening(false);
    }
  }

  function startVoiceInput() {
    if (listening) {
      stopVoiceInput();
      return;
    }
    if (transcribing) return;

    if (micEngine === "ai") {
      void startAiMicCapture();
      return;
    }

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMicEngine("ai");
      void startAiMicCapture();
      return;
    }

    finalizedTranscriptRef.current = input.trim();
    pendingInterimRef.current = "";
    keepListeningRef.current = true;
    setListening(true);
    startLiveRecognitionSession(SpeechRec as Parameters<typeof startLiveRecognitionSession>[0]);
  }

  function speakText(rawText: string, messageId: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const spoken = prepareSpeechText(rawText);
    if (!spoken) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(spoken);
    const availableVoices = voices.length ? voices : window.speechSynthesis.getVoices();
    const voice = pickModernVoice(availableVoices, selectedVoice);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang || "en-IN";
    } else {
      utterance.lang = "en-IN";
    }
    utterance.rate = 1.03;
    utterance.pitch = 1.02;
    utterance.onend = utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(messageId);
    window.speechSynthesis.speak(utterance);
  }

  function toggleSpeech(message: ChatMsg) {
    if (!("speechSynthesis" in window)) return;
    if (speakingId === message.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    speakText(message.content, message.id);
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
  const recentOrder = orders.find((o) => o.order_id === selectedOrderId) ?? activeOrders[0] ?? orders[0];
  const firstName = user.name.split(" ")[0];
  const itemCount = cart?.items.reduce((n, item) => n + item.quantity, 0) ?? 0;
  const usual = suggestions?.preferences?.usual_dishes?.[0];
  const busy = sending || cartBusy || transcribing;
  const modernVoiceOptions = rankModernVoices(voices).slice(0, 8);
  const activeVoice = pickModernVoice(voices, selectedVoice);
  const latestAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const quickPrompts = [
    { title: "Quick & spicy", detail: "Under ₹300 · within 30 min", prompt: "Order something spicy under ₹300 that arrives in 30 minutes", Icon: Flame, tone: "orange" },
    { title: "Something light", detail: "Chatpata dinner · under ₹250", prompt: "Kuch chatpata aur light dinner bhejo under ₹250", Icon: Leaf, tone: "green" },
    usual ? { title: "My usual order", detail: usual.name, prompt: `Order my usual ${usual.name} from ${usual.restaurantName}`, Icon: History, tone: "blue" }
      : { title: "Find local favourites", detail: "Highly rated options nearby", prompt: "Show me highly rated restaurants that fit my diet and budget", Icon: Compass, tone: "blue" },
    { title: "High-protein meal", detail: "20g+ protein · light calories", prompt: "Suggest a high-protein meal under ₹350 and under 450 calories", Icon: Leaf, tone: "blue" },
    { title: "Group-sized meal", detail: "10 paneer biryanis for the office", prompt: "Order 10 paneer biryanis for the office", Icon: Utensils, tone: "gold" },
  ];

  function newChat() {
    if (busy) return;
    setSessionId(undefined);
    setMessages([]);
    setInput("");
    setCartConfirmPreview(null);
  }

  return (
    <div className="workspace">
      <aside className="workspace-nav">
        <div className="brand-lockup">
          <div className="brand-mark"><Utensils size={21} strokeWidth={2.4} /></div>
          <div><div className="brand-name">twiggy<span>.</span></div><div className="brand-caption">GENIE</div></div>
        </div>
        <button className="nav-new" onClick={newChat} disabled={busy}><Plus size={18} /> New conversation</button>
        <div className="nav-label">Workspace</div>
        <nav className="nav-links" aria-label="Workspace navigation">
          <button className="nav-link active" onClick={() => document.getElementById("genie-chat")?.scrollIntoView({ block: "nearest" })}><MessageCircle size={18} /> Ask Genie <span className="nav-indicator" /></button>
          <button className="nav-link" disabled={busy} onClick={() => setShowExplorer(true)}><Compass size={18} /> Explore menus <ChevronRight size={15} className="ml-auto" /></button>
          <button className="nav-link" disabled={busy} onClick={() => setShowGroupModal(true)}><Users size={18} /> Group order <ChevronRight size={15} className="ml-auto" /></button>
          <button className="nav-link" onClick={() => setShowHistory(true)}><Truck size={18} /> My orders {activeOrders.length > 0 && <span className="nav-counter">{activeOrders.length}</span>}</button>
          <button className="nav-link lab-nav-link" onClick={() => setShowPlayground(true)} disabled={busy}><FlaskConical size={18} /> Evaluator playground <ChevronRight size={14} className="ml-auto"/></button>
        </nav>
        <div className="nav-label nav-label-second">Account & tools</div>
        <nav className="nav-links" aria-label="Account and tools">
          <button className="nav-link" disabled={busy} onClick={() => setShowProfile(true)}><Settings size={18} /> Preferences</button>
          <button className="nav-link" onClick={() => setShowObservability(true)}><Activity size={18} /> Observability</button>
          <button className="nav-link" onClick={() => setShowMcp(true)}><Terminal size={18} /> MCP Connect <ArrowUpRight size={14} className="ml-auto" /></button>
        </nav>
        <div className="nav-bottom">
          <div className="nav-safety">
            <ShieldCheck size={22} />
            <div><strong>Safety by design</strong><p>Diet, allergens and explicit checkout confirmation are enforced by the server.</p></div>
          </div>
          <div className="nav-account">
            <button className="account-profile" disabled={busy} onClick={() => setShowProfile(true)}>
              <span className="avatar">{firstName.slice(0, 1).toUpperCase()}</span>
              <span className="min-w-0"><strong>{user.name}</strong><small>{user.city}</small></span>
            </button>
            <button className="icon-button" onClick={handleLogout} disabled={busy} aria-label="Log out" title="Log out"><LogOut size={17} /></button>
          </div>
        </div>
      </aside>

      <div className="workspace-main">
        <header className="workspace-header">
          <div className="header-context">
            <div className="mobile-brand"><span className="brand-mark"><Utensils size={16}/></span><strong>twiggy.</strong></div>
            <button className="location-button" onClick={() => setShowProfile(true)} disabled={busy}>
              <MapPin size={19} className="location-pin" />
              <span><small>Delivering to</small><strong>{user.city} <ChevronDown size={13} /></strong></span>
            </button>
            <div className="header-address" title={user.address}>{user.address}</div>
          </div>
          <div className="header-actions">
            <div className={`connection-status ${geminiConfigured ? "connected" : "fallback"}`} title={geminiConfigured ? "Gemini is configured; Genie uses the MCP server for commerce." : "Local deterministic fallback is enabled."}>
              <span className="connection-dot" /> {geminiConfigured ? "Gemini enabled" : "Local fallback"}
            </div>
            <button className="header-profile" onClick={() => setShowProfile(true)} disabled={busy} title="Edit preferences"><span className="avatar small">{firstName.slice(0, 1).toUpperCase()}</span><span className="header-profile-name">{firstName}</span><ChevronDown size={14}/></button>
          </div>
        </header>
        <div className="mobile-nav" aria-label="Mobile workspace navigation">
          <button onClick={newChat} disabled={busy}><Plus size={16}/> New chat</button>
          <button onClick={() => setShowExplorer(true)} disabled={busy}><Compass size={16}/> Explore</button>
          <button onClick={() => setShowGroupModal(true)} disabled={busy}><Users size={16}/> Group</button>
          <button onClick={() => setShowHistory(true)}><History size={16}/> Orders</button>
          <button onClick={() => setShowMcp(true)}><Terminal size={16}/> MCP</button>
          <button onClick={() => setShowPlayground(true)} disabled={busy}><FlaskConical size={16}/> Playground</button>
          <button onClick={() => setShowObservability(true)}><Activity size={16}/> Metrics</button>
          <button onClick={() => document.getElementById("live-cart")?.scrollIntoView({ behavior: "smooth" })}><ShoppingBag size={16}/> Cart ({itemCount})</button>
          <button onClick={handleLogout} disabled={busy} aria-label="Log out"><LogOut size={16}/></button>
        </div>

        <main className="workspace-content">
          <div className="workspace-heading">
            <div><h1>Genie<span>.</span></h1><p>Your personal food ordering assistant</p></div>
            <div className="workspace-heading-actions"><button className="secondary-button lab-launch" disabled={busy} onClick={() => setShowPlayground(true)}><FlaskConical size={17}/> Test Genie <ArrowUpRight size={14}/></button><button className="secondary-button" disabled={busy} onClick={() => setShowGroupModal(true)}><Users size={17} /> Group order <ArrowUpRight size={16} /></button><button className="secondary-button" disabled={busy} onClick={() => setShowExplorer(true)}><Compass size={17} /> Browse restaurants <ArrowUpRight size={16} /></button></div>
          </div>
          {!geminiConfigured && <div className="fallback-banner"><AlertTriangle size={17} /> Local fallback mode is active. The same commerce and safety tools are available; live Gemini reasoning is not enabled.</div>}
          <div className="workspace-grid">
            <section id="genie-chat" className="chat-panel">
              <div className="panel-heading chat-heading">
                <div className="heading-with-icon"><span className="genie-avatar"><Sparkles size={20}/></span><div><h2>Chat with Genie</h2><p>{sending ? "Working on your request…" : "Ready to help • English & Hinglish"}</p></div></div>
                <span className="safe-chip"><ShieldCheck size={15} /> Safety checks on</span>
              </div>
              <div className="chat-scroll" aria-live="polite" aria-label="Conversation">
                {messages.length === 0 && (
                  <div className="welcome-area">
                    <div className="welcome-context"><span className="context-dot"/>{suggestions?.context.label ?? "Your next meal"}</div>
                    <h2>What are you<br className="welcome-break"/> craving, <em>{firstName}?</em></h2>
                    <p>Tell me what you want to eat. I'll find options, build your cart and let you review every detail before you order.</p>
                    {suggestions?.context && (
                      <button className="context-suggestion" disabled={busy} onClick={() => sendChat(suggestions.context.prompts[0])}>
                        <CloudRain size={21}/><span><strong>{suggestions.context.city} · {suggestions.context.weatherSummary}</strong><small>{suggestions.context.recommendedCuisines.slice(0, 3).join(" · ")} <span className="muted"> (demo weather)</span></small></span><ArrowUpRight size={17} className="ml-auto"/>
                      </button>
                    )}
                    <div className="suggestion-heading">Get started with an idea</div>
                    <div className="suggestions-grid">
                      {quickPrompts.map(({ title, detail, prompt, Icon, tone }) => (
                        <button key={title} className="prompt-card" disabled={busy} onClick={() => sendChat(prompt)}>
                          <span className={`prompt-icon ${tone}`}><Icon size={20}/></span><span className="prompt-copy"><strong>{title}</strong><small>{detail}</small></span><ArrowUpRight size={14} className="prompt-arrow"/>
                        </button>
                      ))}
                    </div>
                    <div className="welcome-note"><ShieldCheck size={15}/> Your dietary preferences are applied to every order.</div>
                  </div>
                )}

                {messages.map((m) => {
                  if (m.role === "system_event") return <div key={m.id} className="system-event"><Truck size={15}/>{m.content}</div>;
                  const isUser = m.role === "user";
                  const preview = [...(m.toolTrace ?? [])].reverse().find((t) => t.tool === "preview_order" && t.ok)?.result as {total?: number; expires_at?: string; delivery_address?: string} | undefined;
                  const showConfirm = !isUser && m.id === latestAssistant?.id && m.hasPendingConfirmation && !cart?.empty;
                  return (
                    <article key={m.id} className={`message ${isUser ? "user-message" : "assistant-message"}`}>
                      {!isUser && <span className="message-avatar genie-avatar"><Sparkles size={17}/></span>}
                      <div className="message-main">
                        <div className="message-label">{isUser ? "You" : "Genie"} {!isUser && m.engine && <span className="engine-label">{m.engine === "offline-fallback" ? "Local fallback" : m.engine}{m.latencyMs !== undefined && ` · ${(m.latencyMs / 1000).toFixed(1)}s`}</span>}</div>
                        <div className="message-content">
                          {!isUser && !!m.toolTrace?.length && <ExecutionTrace items={m.toolTrace} running={sending && m.id === latestAssistant?.id}/>}
                          {m.content ? <div className="message-text">{isUser ? <p>{m.content}</p> : renderFormattedText(m.content)}</div> : <div className="thinking"><span/><span/><span/> <span className="thinking-text">Genie is working…</span></div>}
                          {showConfirm && (
                            <div className="chat-confirm">
                              <div className="heading-with-icon"><ShieldCheck size={21}/><div><strong>{m.requiresHighValue ? "High-value order approval" : "Ready for your approval"}</strong><p>{preview?.total !== undefined ? money(preview.total) : "Review your cart total"} · {m.requiresHighValue ? "Extra confirmation required" : "Nothing is placed until you confirm"}</p></div></div>
                              <button className="confirm-button" disabled={busy} onClick={() => {
                                if (preview?.expires_at && Date.parse(preview.expires_at) <= Date.now()) { setCartNotice("The preview expired. Ask Genie to preview again."); setMessages((prev) => prev.map((msg) => ({...msg, hasPendingConfirmation: false}))); return; }
                                sendChat(m.requiresHighValue ? "Yes, I confirm placing this high-value order above ₹2000" : "Yes, place the order");
                              }}><CheckCircle2 size={17}/>{m.requiresHighValue ? "Confirm high-value order" : "Yes, place order"}</button>
                            </div>
                          )}
                        </div>
                        {!isUser && m.content && (!sending || m.id !== latestAssistant?.id) && (
                          <button className="read-aloud" onClick={() => toggleSpeech(m)} aria-label={speakingId === m.id ? "Stop reading" : "Read response aloud"}>{speakingId === m.id ? <VolumeX size={15}/> : <Volume2 size={15}/>} {speakingId === m.id ? "Stop reading" : "Read aloud"}</button>
                        )}
                      </div>
                    </article>
                  );
                })}
                <div ref={chatEndRef}/>
              </div>

              <div className="composer-area">
                <form className="composer" onSubmit={(e) => { e.preventDefault(); sendChat(input); }}>
                  <input
                    value={input}
                    onChange={(e) => {
                      setInput(e.target.value);
                      finalizedTranscriptRef.current = e.target.value;
                      pendingInterimRef.current = "";
                    }}
                    maxLength={2000}
                    aria-label="Message Genie"
                    placeholder={
                      transcribing
                        ? "Transcribing your voice clip with Gemini AI…"
                        : listening
                        ? micEngine === "ai"
                          ? "Recording audio… click mic when done to transcribe with Gemini AI"
                          : "Listening continuously… speak naturally, click mic or Send when ready"
                        : "Ask Genie anything about your next meal…"
                    }
                  />
                  <div className="composer-actions">
                    <button
                      type="button"
                      className={`text-button text-xs px-2 ${micEngine === "ai" ? "text-orange-700 font-semibold" : ""}`}
                      onClick={() => {
                        if (listening) stopVoiceInput();
                        setMicEngine((e) => (e === "live" ? "ai" : "live"));
                      }}
                      title="Switch between Live browser dictation and AI Mic (Gemini audio transcription for Hinglish & noisy mics)"
                    >
                      {micEngine === "ai" ? "AI Mic" : "Live Mic"}
                    </button>
                    <button type="button" className="text-button text-xs px-2" onClick={() => setVoiceMode((m) => m === "hinglish" ? "en" : "hinglish")} title="Voice transcript mode (always outputs Roman Hinglish/English, never Devanagari)">
                      {voiceMode === "hinglish" ? "Hinglish" : "EN"}
                    </button>
                    <button
                      type="button"
                      className={`voice-button ${listening ? "listening" : ""}`}
                      onClick={startVoiceInput}
                      disabled={transcribing}
                      aria-label={listening ? "Stop voice input" : "Start voice input"}
                      title={
                        transcribing
                          ? "Transcribing audio..."
                          : listening
                          ? "Stop listening"
                          : micEngine === "ai"
                          ? "Record clip for Gemini AI Hinglish transcription"
                          : "Continuous voice input"
                      }
                    >
                      {transcribing ? <Loader2 size={18} className="animate-spin"/> : listening ? <MicOff size={20}/> : <Mic size={20}/>}
                    </button>
                    <button type="submit" className="send-button" disabled={busy || !input.trim()} aria-label="Send message">{sending ? <Loader2 size={18} className="animate-spin"/> : <Send size={18}/>} <span>Send</span></button>
                  </div>
                </form>
                <div className="composer-caption">
                  <span><ShieldCheck size={13}/> Review before every order</span>
                  <div className="flex items-center gap-2 flex-wrap">
                    {modernVoiceOptions.length > 0 && (
                      <select
                        aria-label="AI voice selection"
                        value={selectedVoice}
                        onChange={(e) => setSelectedVoice(e.target.value)}
                        title={activeVoice ? `Active voice: ${activeVoice.name}` : "Choose AI voice"}
                        className="text-[11px] bg-transparent border border-slate-200 rounded-lg px-2 py-0.5 text-slate-600 max-w-[170px] truncate"
                      >
                        <option value="auto">
                          Auto AI Voice{activeVoice ? ` (${activeVoice.name.replace(/Microsoft |Google |Online \(Natural\) - |Desktop /g, "")})` : ""}
                        </option>
                        {modernVoiceOptions.map((v) => (
                          <option key={v.name} value={v.name}>
                            {v.name.replace(/Microsoft |Online \(Natural\) - |Desktop /g, "")}
                          </option>
                        ))}
                      </select>
                    )}
                    <button type="button" className="text-button text-xs flex items-center gap-1" onClick={() => setAutoSpeak((v) => !v)}>
                      {autoSpeak ? <Volume2 size={13}/> : <VolumeX size={13}/>} {autoSpeak ? "Auto-voice ON" : "Auto-voice OFF"}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <aside className="checkout-column">
              <section className="right-panel preferences-panel">
                <div className="panel-heading compact"><div className="heading-with-icon"><span className="section-icon green"><ShieldCheck size={19}/></span><div><h2>Your preferences</h2><p>Applied to every request</p></div></div><button className="text-button" disabled={busy} onClick={() => setShowProfile(true)}>Edit</button></div>
                <div className="preference-content">
                  <div className="preference-row"><span><Leaf size={16}/> Diet</span><strong>{DIET_LABELS[user.diet]}</strong></div>
                  <div className="preference-row"><span><Wallet size={16}/> Budget</span><strong>{money(user.defaultBudget)}</strong></div>
                  <div className="allergen-row"><span>Blocked allergens</span><div>{user.allergens.length ? user.allergens.map((a) => <span className="allergen-pill" key={a}>{a.replace(/_/g, " ")}</span>) : <span className="muted">None selected</span>}</div></div>
                </div>
              </section>
              <section id="live-cart" className="right-panel cart-panel">
                <div className="panel-heading compact"><div className="heading-with-icon"><span className="section-icon orange"><ShoppingBag size={19}/></span><div><h2>Your cart</h2><p>{itemCount ? `${itemCount} ${itemCount === 1 ? "item" : "items"} · live` : "Ready when you are"}</p></div></div><span className="count-pill">{itemCount}</span></div>
                <div className="cart-content">
                  {cartNotice && <div className="notice" role="alert"><AlertTriangle size={16}/><span>{cartNotice}</span><button className="text-button" onClick={() => setCartNotice("")} aria-label="Dismiss notice">×</button></div>}
                  {!cart ? <div className="cart-empty"><Loader2 className="animate-spin" size={22}/><p>Loading your cart…</p></div> : cart.empty ? (
                    <div className="cart-empty"><div className="empty-cart-icon"><ShoppingBag size={28} strokeWidth={1.5}/></div><h3>Your bag is empty</h3><p>Ask Genie for food or browse menus to add something delicious.</p><button className="secondary-button" disabled={busy} onClick={() => setShowExplorer(true)}>Explore menus <ArrowRight size={15}/></button></div>
                  ) : (
                    <>
                      <div className="cart-restaurant"><div><strong>{cart.restaurant?.name}</strong><small>{cart.restaurant?.city}</small></div><span className="eta-chip"><Clock size={14}/> {cart.estimated_eta_minutes} min</span></div>
                      <div className="cart-items">{cart.items.map((item) => (
                        <div className="cart-item" key={item.dish_id}>
                          <div className="cart-item-name"><strong>{item.name}</strong><small>{money(item.unit_price)} each · {item.veg_type}{item.jain_friendly ? " · Jain" : ""}</small></div>
                          <div className="cart-item-controls"><div className="quantity-stepper"><button disabled={busy} aria-label={`Decrease ${item.name}`} onClick={() => updateCartQty(item.dish_id, item.quantity - 1)}>{item.quantity === 1 ? <Trash2 size={13}/> : <Minus size={14}/>}</button><strong>{item.quantity}</strong><button disabled={busy || item.quantity >= 50} aria-label={`Increase ${item.name}`} onClick={() => updateCartQty(item.dish_id, item.quantity + 1)}><Plus size={14}/></button></div><strong>{money(item.line_total)}</strong></div>
                        </div>
                      ))}</div>
                      <div className="cart-totals"><div><span>Subtotal</span><strong>{money(cart.subtotal)}</strong></div><div><span>Delivery fee</span><strong>{cart.delivery_fee ? money(cart.delivery_fee) : "Free"}</strong></div><div className="cart-total"><span>Total</span><strong>{money(cart.total)}</strong></div></div>
                      {cart.nutrition_totals && cart.nutrition_totals.calories > 0 && (
                        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 px-3 py-2 text-[11px] text-emerald-900 flex flex-wrap items-center justify-between gap-1.5">
                          <span><strong>{cart.nutrition_totals.calories}</strong> kcal</span>
                          <span><strong>{cart.nutrition_totals.protein_g}g</strong> protein</span>
                          <span><strong>{cart.nutrition_totals.carbs_g}g</strong> carbs</span>
                          <span><strong>{cart.nutrition_totals.fat_g}g</strong> fat</span>
                          <span className="font-semibold">Score {cart.nutrition_totals.avg_health_score}/100</span>
                        </div>
                      )}
                      <div className={`budget-state ${cart.within_budget ? "" : "over-budget"}`}><Wallet size={15}/>{cart.within_budget ? `Within your ${money(cart.user_budget)} budget` : `${money(cart.total - cart.user_budget)} above your budget`}</div>
                      <div className="budget-meter" role="progressbar" aria-label="Budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(cart.total / Math.max(1, cart.user_budget) * 100))}><div className={cart.within_budget ? "" : "over"} style={{width: `${Math.min(100, cart.total / Math.max(1, cart.user_budget) * 100)}%`}}/></div>
                      {cart.requires_high_value_confirm && <div className="notice"><AlertTriangle size={17}/> Order exceeds ₹2,000. Explicit high-value confirmation is required.</div>}
                      {!cartConfirmPreview ? <button className="primary-button checkout-button" disabled={busy} onClick={handleManualPreview}>{cartBusy ? <Loader2 size={17} className="animate-spin"/> : <ShieldCheck size={17}/>} Review order <ArrowRight size={17}/></button> : (
                        <div className="manual-preview">
                          <div className="heading-with-icon"><CheckCircle2 size={19}/><div><strong>Order preview</strong><p>Check your total and delivery address.</p></div></div>
                          <p className="preview-address"><MapPin size={15}/>{cartConfirmPreview.delivery_address}</p>
                          <div className="preview-id"><span>Confirmation ID</span><code>{cartConfirmPreview.confirmation_id}</code><small>Expires at {new Date(cartConfirmPreview.expires_at).toLocaleTimeString("en-IN", {hour:"2-digit",minute:"2-digit"})}</small></div>
                          <button className="confirm-button" disabled={busy} onClick={handleManualPlace}>{cartConfirmPreview.requires_high_value_confirm ? "Confirm high-value " : "Confirm & place "}{money(cartConfirmPreview.total)}</button>
                          <button className="text-button preview-back" disabled={busy} onClick={() => setCartConfirmPreview(null)}>Back to cart</button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </section>
              <section id="order-tracker" className="right-panel tracker-panel">
                <div className="panel-heading compact"><div className="heading-with-icon"><span className="section-icon blue"><Truck size={19}/></span><div><h2>Order tracking</h2><p>{activeOrders.length ? `${activeOrders.length} active order${activeOrders.length > 1 ? "s" : ""}` : "Order history"}</p></div></div><span className={`live-chip ${orderStream ? "" : "offline"}`}><span/>{orderStream ? "Live" : "Reconnecting"}</span></div>
                <div className="tracker-content">
                  {!recentOrder ? <div className="no-orders"><Truck size={24}/><p>No orders yet</p><small>Confirmed orders appear here with live updates.</small></div> : (
                    <>
                      {orders.length > 1 && <select className="order-select" aria-label="Select order to track" value={recentOrder.order_id} onChange={(e) => setSelectedOrderId(e.target.value)}>{orders.map((o) => <option value={o.order_id} key={o.order_id}>{o.restaurant.name} · {statusLabel(o.status)}</option>)}</select>}
                      <div className="tracked-order"><div><strong>{recentOrder.restaurant.name}</strong><small>{recentOrder.order_id}</small></div><strong>{money(recentOrder.total)}</strong></div>
                      {recentOrder.status === "CANCELLED" ? <div className="notice"><XCircle size={17}/> Order cancelled</div> : (
                        <>
                          <div className="tracker-status"><strong>{statusLabel(recentOrder.status)}</strong>{recentOrder.status !== "DELIVERED" && <span>ETA {recentOrder.estimated_eta_minutes} min</span>}</div>
                          <div className="order-progress"><div style={{width: `${Math.max(0, ORDER_STEPS.indexOf(recentOrder.status)) / (ORDER_STEPS.length-1) * 100}%`}}/></div>
                          <ol className="order-steps">{ORDER_STEPS.map((step, idx) => {
                            const currentIdx = ORDER_STEPS.indexOf(recentOrder.status);
                            return <li key={step} className={idx === currentIdx ? "current" : idx < currentIdx ? "complete" : ""}><span>{idx < currentIdx || recentOrder.status === "DELIVERED" ? <CheckCircle2 size={16}/> : idx === currentIdx ? <span className="current-dot"/> : <span className="step-dot"/>}</span>{ORDER_LABELS[idx]}</li>;
                          })}</ol>
                        </>
                      )}
                      {["PLACED","ACCEPTED","PREPARING"].includes(recentOrder.status) && <button className="cancel-button" disabled={busy} onClick={() => handleCancelOrder(recentOrder.order_id)}>Cancel order</button>}
                    </>
                  )}
                  <button className="secondary-button w-full mt-3" onClick={() => setShowHistory(true)}><History size={15}/> Last 10 orders & reviews <ArrowRight size={15}/></button>
                </div>
              </section>
            </aside>
          </div>
        </main>
      </div>
      {showProfile && <ProfileModal token={token} user={user} onClose={() => setShowProfile(false)} onUpdated={(u) => { setUser(u); setCartConfirmPreview(null); setMessages((prev) => prev.map((m) => ({...m, hasPendingConfirmation:false}))); refreshWorkspaceData(token).catch(() => {}); }}/>}
      {showMcp && <McpModal token={token} onClose={() => setShowMcp(false)}/>}
      {showExplorer && <ExplorerModal token={token} city={user.city} onClose={() => setShowExplorer(false)} onCartChanged={() => { setCartConfirmPreview(null); setMessages((prev) => prev.map((m) => ({...m, hasPendingConfirmation:false}))); refreshWorkspaceData(token).catch(() => {}); }}/>}
      {showHistory && <OrderHistoryModal token={token} onClose={() => setShowHistory(false)} onTrack={(id) => {
        setSelectedOrderId(id); setShowHistory(false);
        refreshWorkspaceData(token).catch(() => {});
        requestAnimationFrame(() => document.getElementById("order-tracker")?.scrollIntoView({ behavior: "smooth", block: "center" }));
      }}/>}
      {showObservability && <ObservabilityModal token={token} onClose={() => setShowObservability(false)} />}
      {showPlayground && <EvaluatorPlayground onClose={() => setShowPlayground(false)}/>}
      {showGroupModal && <GroupOrderModal token={token} city={user.city} preferredRestaurantId={cart?.restaurant?.restaurant_id} onClose={() => setShowGroupModal(false)} />}
    </div>
  );
}
