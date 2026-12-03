"use client";

import { Bot, Send, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";

type Msg = { role: "user" | "assistant"; content: string };

const CHIPS = [
  "Which loans am I eligible for?",
  "How can I improve my credit score?",
  "What EMI would ₹5 lakh for 3 years cost at 12%?",
  "What is FOIR and why does it matter?",
  "Should I choose a longer tenure?",
];
const STORAGE = "loanscope.assistant";

/** Chat with the LoanScope Assistant (Claude Haiku). History stays in this browser and can be cleared. */
export function AssistantChat() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [language, setLanguage] = useState<"en" | "hi" | "te">("en");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORAGE) ?? "[]") as Msg[];
      if (Array.isArray(saved)) setMessages(saved.slice(-20));
    } catch {
      // Storage blocked: start empty.
    }
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE, JSON.stringify(messages.slice(-20)));
    } catch {
      // Ignore.
    }
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  async function send(text: string) {
    const content = text.trim().slice(0, 2000);
    if (!content || busy) return;
    const history: Msg[] = [...messages, { role: "user" as const, content }].slice(-20);
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history.filter((m) => m.content), language }),
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "The assistant is unavailable.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let reply = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        reply += decoder.decode(value, { stream: true });
        setMessages([...history, { role: "assistant", content: reply }]);
      }
    } catch (err) {
      setMessages([...history, { role: "assistant", content: err instanceof Error ? err.message : "Something went wrong." }]);
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  return (
    <div className="flex min-h-[32rem] flex-col rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
        <p className="flex items-center gap-2 font-medium">
          <Bot className="size-5 text-accent" aria-hidden="true" /> LoanScope Assistant
        </p>
        <div className="flex items-center gap-2">
          <label htmlFor="assistant-language" className="sr-only">
            Reply language
          </label>
          <Select id="assistant-language" value={language} onChange={(e) => setLanguage(e.target.value as "en" | "hi" | "te")} className="h-9 w-auto py-0 text-sm">
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
            <option value="te">తెలుగు</option>
          </Select>
          <Button variant="ghost" size="sm" onClick={() => setMessages([])} disabled={busy || messages.length === 0} aria-label="Clear chat">
            <Trash2 aria-hidden="true" /> Clear
          </Button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite" aria-busy={busy}>
        {messages.length === 0 && (
          <div>
            <p className="text-muted-foreground">Ask about loans, EMIs, eligibility or your credit score. Try:</p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {CHIPS.map((c) => (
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
            <p
              className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-[0.95rem] leading-relaxed [overflow-wrap:anywhere] ${
                m.role === "user" ? "bg-primary text-primary-foreground" : "bg-rail"
              }`}
            >
              <span className="sr-only">{m.role === "user" ? "You: " : "Assistant: "}</span>
              {m.content || (busy && i === messages.length - 1 ? "Thinking…" : "")}
            </p>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form onSubmit={onSubmit} className="flex gap-2 border-t border-line p-3">
        <label htmlFor="assistant-input" className="sr-only">
          Your question
        </label>
        <input
          id="assistant-input"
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
      <p className="px-4 pb-3 text-xs text-muted-foreground">
        AI answers can be wrong. LoanScope is not a lender and cannot promise approval. Never share OTPs, passwords or your full PAN or Aadhaar.
      </p>
    </div>
  );
}
