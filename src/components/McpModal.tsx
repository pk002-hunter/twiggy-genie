"use client";

import React, { useState, useEffect } from "react";
import { X, Copy, Check, Terminal, Eye, EyeOff, ShieldCheck } from "lucide-react";

export function McpModal({
  token,
  onClose,
}: {
  token: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  const [copyError, setCopyError] = useState("");
  useEffect(() => {
    const listener = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [onClose]);
  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const mcpUrl = `${origin}/mcp`;

  const clientConfig = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  const copy = async (label: string, text: string) => {
    setCopyError("");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 1800);
    } catch { setCopyError("Clipboard unavailable. Reveal and copy the text manually."); }
  };

  return (
    <div className="fixed inset-0 z-50 modal-overlay backdrop-blur-sm flex items-center justify-center p-4">
      <div role="dialog" aria-modal="true" aria-label="MCP Connect" className="app-modal bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="section-icon green"><Terminal className="w-5 h-5" /></span>
            <h2 className="text-xl font-bold text-slate-900">MCP Connect</h2>
          </div>
          <button aria-label="Close MCP connect" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          Connect Claude Desktop, Cursor, or MCP Inspector to Twiggy&apos;s remote Streamable HTTP
          MCP server using your personal bearer token. All 8 tools enforce your diet, allergen,
          closed-restaurant, and confirmation-ID guardrails in code.
        </p>
        <div className="flex gap-2 items-center text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-100 p-3 rounded-xl"><ShieldCheck size={16}/> 8 typed commerce tools · Per-user Bearer authentication</div>
        {copyError && <div className="notice" role="alert">{copyError}</div>}

        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-700">Streamable HTTP Endpoint</span>
            <button
              onClick={() => copy("url", mcpUrl)}
              className="text-xs text-orange-600 hover:underline flex items-center gap-1"
            >
              {copied === "url" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied === "url" ? "Copied" : "Copy URL"}
            </button>
          </div>
          <code className="block bg-slate-900 text-amber-300 text-xs p-2.5 rounded-xl overflow-x-auto">
            {mcpUrl}
          </code>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-700">Your Bearer Token</span>
            <button onClick={() => setReveal(!reveal)} className="text-xs flex items-center gap-1 text-slate-600 ml-auto mr-3">{reveal ? <EyeOff size={14}/> : <Eye size={14}/>} {reveal ? "Hide" : "Reveal"}</button>
            <button
              onClick={() => copy("token", token)}
              className="text-xs text-orange-600 hover:underline flex items-center gap-1"
            >
              {copied === "token" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied === "token" ? "Copied" : "Copy Token"}
            </button>
          </div>
          <code className="block bg-slate-100 text-slate-800 text-xs p-2.5 rounded-xl break-all font-mono">
            {reveal ? token : "twg_••••••••••••••••••••••••••••••"}
          </code>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-700">
              MCP Client Config (Cursor / Claude / Inspector)
            </span>
            <button
              onClick={() => copy("cfg", clientConfig)}
              className="text-xs text-orange-600 hover:underline flex items-center gap-1"
            >
              {copied === "cfg" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied === "cfg" ? "Copied" : "Copy JSON"}
            </button>
          </div>
          <pre className="bg-slate-950 text-slate-100 text-xs p-3 rounded-xl overflow-x-auto">
            {reveal ? clientConfig : clientConfig.replace(token, "YOUR_BEARER_TOKEN")}
          </pre>
        </div>
      </div>
    </div>
  );
}
