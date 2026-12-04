"use client";

import { Bot, History, Send, Trash2, UserRound } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { AskDetail } from "./ask";

type Source = { n: number; title: string; url: string | null };
type Msg = { role: "user" | "assistant"; content: string; sources?: Source[]; model?: string };
type ModelChoice = { id: string; name: string; family: string };
const MODEL_KEY = "loanscope.assistant.model";
type Lang = "en" | "hi" | "te";
type Saved = { id: string; title: string; updated_at: string };

const CHIPS: Record<Lang, string[]> = {
  en: ["Which loan suits me?", "Why was I rejected?", "How do I improve my score?", "Explain my report", "What EMI would ₹5 lakh for 3 years cost at 12%?"],
  hi: ["मेरे लिए कौन-सा लोन सही है?", "मेरा आवेदन क्यों अस्वीकार हुआ?", "मैं अपना क्रेडिट स्कोर कैसे सुधारूँ?", "मेरी रिपोर्ट समझाइए"],
  te: ["నాకు ఏ లోన్ సరిపోతుంది?", "నా దరఖాస్తు ఎందుకు తిరస్కరించబడింది?", "నా క్రెడిట్ స్కోర్ ఎలా మెరుగుపరచాలి?", "నా రిపోర్ట్ వివరించండి"],
};

const TOOL_LABELS: Record<string, string> = {
  calculate_emi: "Calculating the EMI…",
  estimate_safe_loan: "Working out a safe amount…",
  compare_products: "Comparing loan products…",
  search_knowledge_base: "Searching LoanScope guides…",
  get_my_eligibility: "Checking your eligibility results…",
  get_my_credit_summary: "Reading your credit report summary…",
  get_application_status: "Checking your application…",
  get_repayment_schedule: "Checking your repayments…",
  explain_decision: "Looking at the decision…",
  talk_to_loan_officer: "Creating a request for a loan officer…",
};

/**
 * Chat with the LoanScope Assistant. Signed-in users' conversations are saved
 * (and can be deleted); visitors' stay in this browser tab only.
 */
export function AssistantChat({ compact = false, ask = null }: { compact?: boolean; ask?: AskDetail | null }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [language, setLanguage] = useState<Lang>("en");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [choices, setChoices] = useState<ModelChoice[]>([]);
  const [model, setModel] = useState<string>("");
  const endRef = useRef<HTMLDivElement>(null);
  const modelName = (id: string | undefined) => (id ? (choices.find((c) => c.id === id)?.name ?? id) : undefined);

  // Models an admin lets customers pick (Admin → AI models). No picker when there is only one.
  useEffect(() => {
    fetch("/api/assistant/models", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { defaultModel: ModelChoice | null; choices: ModelChoice[] }) => {
        const list = d.choices ?? [];
        setChoices(list.length ? list : d.defaultModel ? [d.defaultModel] : []);
        let saved = "";
        try {
          saved = localStorage.getItem(MODEL_KEY) ?? "";
        } catch {
          // Storage blocked: use the default.
        }
        setModel(list.some((c) => c.id === saved) ? saved : (d.defaultModel?.id ?? ""));
      })
      .catch(() => {});
  }, []);

  function pickModel(id: string) {
    setModel(id);
    try {
      localStorage.setItem(MODEL_KEY, id);
    } catch {
      // Storage blocked: the choice lasts for this page only.
    }
  }

  const loadSaved = useCallback(async () => {
    const res = await fetch("/api/assistant/sessions", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setSaved(((await res.json()) as { sessions: Saved[] }).sessions);
  }, []);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { signedIn?: boolean }) => {
        setSignedIn(Boolean(d.signedIn));
        if (d.signedIn) void loadSaved();
      })
      .catch(() => {});
  }, [loadSaved]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, status]);

  // A question handed over by an "Ask the AI" button (sent once per request).
  const lastAsk = useRef<number | null>(null);
  useEffect(() => {
    if (ask && ask.id !== lastAsk.current && !busy) {
      lastAsk.current = ask.id;
      void send(ask.text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);

  async function send(text: string) {
    const content = text.trim().slice(0, 2000);
    if (!content || busy) return;
    const history: Msg[] = [...messages, { role: "user" as const, content }].slice(-20);
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    setNotice(null);
    let reply = "";
    let sources: Source[] | undefined;
    let answeredBy: string | undefined;
    const show = () => setMessages([...history, { role: "assistant", content: reply, sources, model: answeredBy }]);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history.filter((m) => m.content).map(({ role, content }) => ({ role, content })), language, sessionId: sessionId ?? undefined, model: choices.length > 1 && model ? model : undefined }),
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "The assistant is unavailable.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as { t: string; v: unknown };
          if (ev.t === "session") setSessionId(ev.v as string);
          else if (ev.t === "model") answeredBy = ev.v as string;
          else if (ev.t === "tool") setStatus(TOOL_LABELS[ev.v as string] ?? "Working…");
          else if (ev.t === "text") {
            setStatus(null);
            reply += ev.v as string;
            show();
          } else if (ev.t === "sources") {
            sources = ev.v as Source[];
            show();
          } else if (ev.t === "error") {
            reply = reply ? `${reply}\n\n${ev.v as string}` : (ev.v as string);
            show();
          }
        }
      }
      if (signedIn) void loadSaved();
    } catch (err) {
      setMessages([...history, { role: "assistant", content: err instanceof Error ? err.message : "Something went wrong." }]);
    } finally {
      setBusy(false);
      setStatus(null);
    }
  }

  async function openSaved(id: string) {
    const res = await fetch(`/api/assistant/sessions/${id}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { messages: Msg[] };
    setMessages(data.messages.map((m) => ({ ...m, sources: Array.isArray(m.sources) && m.sources.length ? m.sources : undefined })));
    setSessionId(id);
    setShowHistory(false);
  }

  async function deleteSaved(id: string | "all") {
    await fetch(id === "all" ? "/api/assistant/sessions" : `/api/assistant/sessions/${id}`, { method: "DELETE" });
    if (id === "all" || id === sessionId) newChat();
    await loadSaved();
  }

  function newChat() {
    setMessages([]);
    setSessionId(null);
    setNotice(null);
  }

  async function talkToOfficer() {
    const lastQuestion = [...messages].reverse().find((m) => m.role === "user")?.content;
    const res = await fetch("/api/support", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        subject: (lastQuestion ?? "Help with my loan").slice(0, 120),
        body: lastQuestion ?? "I would like to talk to a loan officer.",
        conversation: messages.filter((m) => m.content).map(({ role, content }) => ({ role, content: content.slice(0, 4000) })),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    setNotice(res.ok ? { tone: "success", text: "A loan officer will reply in your notifications, usually within one working day." } : { tone: "error", text: data.error ?? "Could not create the request." });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  return (
    <div className={cn("flex flex-col rounded-xl border border-line bg-surface", compact ? "h-full min-h-0" : "min-h-[34rem]")}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
        <p className="flex items-center gap-2 font-medium">
          <Bot className="size-5 text-accent" aria-hidden="true" /> LoanScope Assistant
        </p>
        <div className="flex flex-wrap items-center gap-1">
          <label htmlFor={compact ? "widget-language" : "assistant-language"} className="sr-only">
            Reply language
          </label>
          <Select id={compact ? "widget-language" : "assistant-language"} value={language} onChange={(e) => setLanguage(e.target.value as Lang)} className="h-9 w-auto py-0 text-sm">
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
            <option value="te">తెలుగు</option>
          </Select>
          {choices.length > 1 && (
            <>
              <label htmlFor={compact ? "widget-model" : "assistant-model"} className="sr-only">
                AI model
              </label>
              <Select
                id={compact ? "widget-model" : "assistant-model"}
                value={model}
                onChange={(e) => pickModel(e.target.value)}
                disabled={busy}
                className={cn("h-9 w-auto py-0 text-sm", compact && "max-w-[9.5rem]")}
              >
                {[...new Set(choices.map((c) => c.family))].map((family) => (
                  <optgroup key={family} label={family}>
                    {choices
                      .filter((c) => c.family === family)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </Select>
            </>
          )}
          {signedIn && (
            <Button variant="ghost" size="sm" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory} aria-label="Past conversations">
              <History aria-hidden="true" />
              {!compact && "History"}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={newChat} disabled={busy || messages.length === 0} aria-label="New chat">
            <Trash2 aria-hidden="true" />
            {!compact && "New chat"}
          </Button>
        </div>
      </div>

      {showHistory && (
        <div className="border-b border-line bg-rail p-3 text-sm">
          {saved.length === 0 ? (
            <p className="text-muted-foreground">No saved conversations yet.</p>
          ) : (
            <>
              <ul className="grid max-h-48 gap-1 overflow-y-auto">
                {saved.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2">
                    <button type="button" onClick={() => openSaved(s.id)} className="min-w-0 truncate text-left hover:text-accent">
                      {s.title}
                    </button>
                    <button type="button" onClick={() => deleteSaved(s.id)} className="shrink-0 text-muted-foreground hover:text-danger" aria-label={`Delete conversation: ${s.title}`}>
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => deleteSaved("all")} className="mt-2 text-sm font-medium text-danger underline">
                Delete all conversation history
              </button>
            </>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite" aria-busy={busy}>
        {messages.length === 0 && (
          <div>
            <p className="text-muted-foreground">
              Ask about loans, EMIs, eligibility or your credit score.{!signedIn && " Sign in for answers about your own report and loans."} Try:
            </p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {CHIPS[language].map((c) => (
                <li key={c}>
                  <button type="button" onClick={() => send(c)} className="rounded-full border border-line px-3 py-1.5 text-left text-sm hover:border-accent hover:text-accent">
                    {c}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div className={cn("max-w-[88%] rounded-2xl px-4 py-2.5 text-[0.95rem] leading-relaxed", m.role === "user" ? "bg-primary text-primary-foreground" : "bg-rail")}>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                <span className="sr-only">{m.role === "user" ? "You: " : "Assistant: "}</span>
                {m.content || (busy && i === messages.length - 1 ? (status ?? "Thinking…") : "")}
              </p>
              {m.role === "assistant" && m.model && m.content && choices.length > 1 && (
                <p className="mt-1 text-xs text-muted-foreground">Answered by {modelName(m.model)}</p>
              )}
              {m.sources && m.sources.length > 0 && (
                <div className="mt-2 border-t border-line pt-2 text-xs">
                  <p className="font-medium">Sources</p>
                  <ol className="mt-1 grid gap-0.5">
                    {m.sources.map((s) => (
                      <li key={s.n}>
                        [{s.n}]{" "}
                        {s.url ? (
                          <Link href={s.url} className="underline hover:text-accent">
                            {s.title}
                          </Link>
                        ) : (
                          s.title
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              {m.role === "assistant" && m.content && <p className="mt-1 text-[0.7rem] text-muted-foreground">AI-generated, for guidance only.</p>}
            </div>
          </div>
        ))}
        {busy && status && messages.at(-1)?.content && <p className="text-sm text-muted-foreground">{status}</p>}
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        <div ref={endRef} />
      </div>

      <form onSubmit={onSubmit} className="flex gap-2 border-t border-line p-3">
        <label htmlFor={compact ? "widget-input" : "assistant-input"} className="sr-only">
          Your question
        </label>
        <input
          id={compact ? "widget-input" : "assistant-input"}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={2000}
          placeholder="Type your question…"
          autoComplete="off"
          className="h-11 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 text-[0.95rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        <Button type="submit" disabled={busy || !input.trim()} aria-label="Send">
          <Send aria-hidden="true" />
        </Button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3">
        <p className="text-xs text-muted-foreground">AI answers can be wrong. LoanScope is not a lender. Never share OTPs, passwords or your full PAN or Aadhaar.</p>
        {signedIn && (
          <button type="button" onClick={talkToOfficer} className="inline-flex items-center gap-1 text-sm font-medium text-accent underline">
            <UserRound className="size-4" aria-hidden="true" /> Talk to a loan officer
          </button>
        )}
      </div>
    </div>
  );
}
