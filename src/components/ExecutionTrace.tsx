"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Clock3, Loader2, ShieldCheck, Terminal } from "lucide-react";

export interface ToolTraceItem {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  ok?: boolean;
  durationMs?: number;
  summary?: string;
  guardrail?: string;
  result?: unknown;
}

const names: Record<string, string> = {
  search_restaurants: "Find matching restaurants", get_menu: "Inspect restaurant menu",
  add_to_cart: "Update cart", view_cart: "Inspect cart", preview_order: "Validate checkout preview",
  place_order: "Place confirmed order", track_order: "Track order", cancel_order: "Cancel order",
};
const guardrails: Record<string, string> = {
  diet_allergen_sanitized: "Diet & allergens filtered", confirmation_id_minted: "Approval required",
  confirmation_id_verified: "Confirmation verified", high_value_verified: "High-value approval verified",
};

function guardrailLabel(value: string) {
  if (value.startsWith("blocked:")) return value.slice(8).toLowerCase().replace(/_/g, " ");
  return guardrails[value] ?? value.replace(/_/g, " ");
}

export function ExecutionTrace({ items, running = false }: { items: ToolTraceItem[]; running?: boolean }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  if (!items.length) return null;
  const completed = items.filter(t => t.ok !== undefined).length;
  const rejected = items.filter(t => t.ok === false).length;
  const measured = items.filter(t => Number.isFinite(t.durationMs));
  const totalMs = measured.reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
  return (
    <section className="execution-trace" aria-label="MCP execution trace">
      <header className="execution-header">
        <div className="execution-title"><span className="execution-terminal"><Terminal size={16}/></span><div><strong>Agent execution</strong><small>Live MCP tool activity</small></div></div>
        <span className={`execution-live ${running ? "is-running" : ""}`}>{running ? <><Loader2 size={13} className="animate-spin"/> Running</> : <><CheckCircle2 size={13}/> {completed}/{items.length} finished</>}</span>
      </header>
      <div className="execution-stats">
        <div><Terminal size={14}/><span><strong>{items.length}</strong> {items.length === 1 ? "call" : "calls"}</span></div>
        <div><Clock3 size={14}/><span><strong>{measured.length ? `${totalMs.toLocaleString()} ms` : "—"}</strong> tool time</span></div>
        <div className={rejected ? "execution-warning" : ""}><ShieldCheck size={14}/><span><strong>{rejected}</strong> rejected</span></div>
      </div>
      <ol className="execution-timeline">
        {items.map((t, i) => {
          const isRunning = t.ok === undefined && running;
          const unknown = t.ok === undefined && !running;
          const open = Boolean(expanded[t.id]);
          const status = isRunning ? "Running" : unknown ? "No result" : t.ok ? "Success" : "Rejected";
          return <li key={t.id} className={`execution-step ${t.ok === false ? "is-rejected" : ""}`}>
            <span className={`execution-node ${isRunning ? "node-running" : t.ok ? "node-ok" : t.ok === false ? "node-rejected" : "node-unknown"}`}>
              {isRunning ? <Loader2 size={14} className="animate-spin"/> : t.ok ? <CheckCircle2 size={14}/> : t.ok === false ? <AlertTriangle size={14}/> : <Clock3 size={14}/>}
            </span>
            <div className="execution-step-body">
              <button className="execution-step-toggle" aria-expanded={open} onClick={() => setExpanded(prev => ({ ...prev, [t.id]: !open }))}>
                <span className="execution-step-name"><strong>{names[t.tool] ?? t.tool}</strong><code>{t.tool}</code></span>
                <span className="execution-step-result"><span className={t.ok === false ? "result-rejected" : ""}>{status}</span><small>{t.durationMs !== undefined ? `${t.durationMs} ms` : `Step ${i + 1}`}</small></span>
                {open ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}
              </button>
              {t.guardrail && <span className={`execution-guardrail ${t.ok === false ? "guardrail-rejected" : ""}`}><ShieldCheck size={12}/>{guardrailLabel(t.guardrail)}</span>}
              {t.ok === false && t.summary && <p className="execution-summary">{t.summary}</p>}
              {open && <div className="trace-details"><div>Tool arguments</div><pre>{JSON.stringify(t.args, null, 2)}</pre>{t.result !== undefined && <><div>Tool response</div><pre>{JSON.stringify(t.result, null, 2)}</pre></>}{t.summary && t.ok !== false && <p className="execution-summary">{t.summary}</p>}</div>}
            </div>
          </li>;
        })}
      </ol>
    </section>
  );
}
