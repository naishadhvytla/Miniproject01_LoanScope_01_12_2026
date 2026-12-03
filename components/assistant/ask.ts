/** Open the floating assistant and ask it a question (from any client component). */
export const ASK_EVENT = "loanscope:ask";
export type AskDetail = { id: number; text: string };

export function askAssistant(text: string) {
  window.dispatchEvent(new CustomEvent<AskDetail>(ASK_EVENT, { detail: { id: Date.now(), text: text.slice(0, 1900) } }));
}
