"use client";

import React, { useEffect, useState } from "react";
import { X, Activity, ShieldCheck, Database, Cpu, CheckCircle2, Loader2, RotateCcw, AlertTriangle } from "lucide-react";

interface TelemetryData {
  catalog: { restaurants: number; dishes: number };
  userStats: {
    ordersCount: number;
    groupOrdersCount: number;
    totalToolCalls: number;
    blockedCalls: number;
    avgToolLatencyMs: number;
    toolCounts: Record<string, number>;
  };
  evalSummary: {
    engine: string;
    intentsEvaluated: number;
    taskSuccessCount: number;
    taskSuccessRatePct: number;
    constraintViolations: number;
    avgToolCalls: number;
    avgLatencyMs: number;
  } | null;
}

export function ObservabilityModal({
  token,
  onClose,
}: {
  token: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<TelemetryData | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setData(null);
    fetch("/api/telemetry", { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error("Metrics are temporarily unavailable."); return r.json(); })
      .then((d) => setData(d))
      .catch(() => { if (!controller.signal.aborted) setError("Could not load metrics. Check the server and try again."); });
    return () => controller.abort();
  }, [token, attempt]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="telemetry-title" className="bg-white rounded-2xl max-w-2xl w-full p-4 sm:p-6 max-h-[92dvh] overflow-y-auto shadow-2xl border border-slate-200 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-orange-600" />
            <h2 id="telemetry-title" className="text-lg font-bold text-slate-900">
              MCP Observability & Guardrail Telemetry
            </h2>
          </div>
          <button aria-label="Close observability" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error ? <div className="py-8 flex flex-col items-center gap-3 text-center text-sm text-slate-600"><AlertTriangle className="text-amber-600" size={24}/><p>{error}</p><button className="secondary-button" onClick={() => setAttempt(n => n + 1)}><RotateCcw size={15}/> Retry</button></div> : !data ? (
          <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500"><Loader2 className="animate-spin" size={17}/> Loading telemetry...</div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Database className="w-3.5 h-3.5" /> Catalog
                </div>
                <div className="text-base font-extrabold text-slate-900 mt-1">
                  {data.catalog.restaurants} / {data.catalog.dishes}
                </div>
                <div className="text-[10px] text-slate-500">Restaurants / Dishes</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Cpu className="w-3.5 h-3.5" /> MCP Calls
                </div>
                <div className="text-base font-extrabold text-slate-900 mt-1">
                  {data.userStats.totalToolCalls}
                </div>
                <div className="text-[10px] text-slate-500">
                  Avg {data.userStats.avgToolLatencyMs} ms
                </div>
              </div>
              <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                <div className="text-[11px] text-red-700 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Rejected calls
                </div>
                <div className="text-base font-extrabold text-red-700 mt-1">
                  {data.userStats.blockedCalls}
                </div>
                <div className="text-[10px] text-red-600">Tool errors or guardrail blocks</div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-[11px] text-emerald-700 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Orders / Groups
                </div>
                <div className="text-base font-extrabold text-emerald-800 mt-1">
                  {data.userStats.ordersCount} / {data.userStats.groupOrdersCount}
                </div>
                <div className="text-[10px] text-emerald-700">Your session history</div>
              </div>
            </div>

            {Object.keys(data.userStats.toolCounts).length > 0 && (
              <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                <div className="text-xs font-bold text-slate-800">MCP Tool Call Distribution</div>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(data.userStats.toolCounts).map(([tool, count]) => (
                    <span
                      key={tool}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-mono text-slate-800"
                    >
                      {tool}: <strong>{count}</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {data.evalSummary && (
              <div className="p-4 rounded-xl bg-slate-900 text-slate-100 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-amber-300">Stored M6 benchmark</span>
                  <span className="text-slate-400">engine: {data.evalSummary.engine}</span>
                </div>
                <p className="text-[11px] text-slate-400">Results from the saved evaluation run, not a live score for your current session.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
                  <div>
                    <div className="text-slate-400">Success</div>
                    <div className="font-bold text-sm">
                      {data.evalSummary.taskSuccessCount}/{data.evalSummary.intentsEvaluated} (
                      {data.evalSummary.taskSuccessRatePct}%)
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Violations</div>
                    <div className="font-bold text-sm text-emerald-400">
                      {data.evalSummary.constraintViolations}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Avg Tools</div>
                    <div className="font-bold text-sm">{data.evalSummary.avgToolCalls}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Avg Latency</div>
                    <div className="font-bold text-sm">{data.evalSummary.avgLatencyMs} ms</div>
                  </div>
                </div>
              </div>
            )}
            {!data.evalSummary && <p className="text-xs text-slate-500 border rounded-xl p-3">No saved benchmark is available yet. Run the evaluation script to publish measured results.</p>}
          </>
        )}
      </div>
    </div>
  );
}
