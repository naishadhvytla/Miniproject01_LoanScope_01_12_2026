/**
 * Phone numbers are E.164 (+<country><number>). India (+91) is the default:
 * a bare 10-digit mobile number starting 6–9 becomes +91XXXXXXXXXX.
 */
const E164 = /^\+[1-9]\d{7,14}$/;
const INDIAN_MOBILE = /^[6-9]\d{9}$/;

export type PhoneResult = { ok: true; e164: string } | { ok: false; error: string };

export function normalizePhone(input: string): PhoneResult {
  const compact = input.replace(/[\s()-]/g, "");
  if (compact === "") return { ok: false, error: "Enter your mobile number." };

  if (compact.startsWith("+")) {
    if (compact.startsWith("+91") && !INDIAN_MOBILE.test(compact.slice(3))) {
      return { ok: false, error: "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9." };
    }
    return E164.test(compact) ? { ok: true, e164: compact } : { ok: false, error: "Enter the number in international format, e.g. +91 98765 43210." };
  }

  const local = compact.replace(/^0/, "").replace(/^91(?=\d{10}$)/, "");
  if (INDIAN_MOBILE.test(local)) return { ok: true, e164: `+91${local}` };
  return { ok: false, error: "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9." };
}

/** +919876543210 -> +91 98765 •••10 (for display; never log full numbers). */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const e164 = phone.startsWith("+") ? phone : `+${phone}`;
  if (e164.startsWith("+91") && e164.length === 13) {
    return `+91 ${e164.slice(3, 8)} •••${e164.slice(11)}`;
  }
  return `${e164.slice(0, 4)}•••${e164.slice(-2)}`;
}
