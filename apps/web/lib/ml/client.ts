import "server-only";
import { serverEnv } from "@/lib/env.server";

/**
 * Server-only client for the Python ML service (PRD §13). Never call the ML
 * service from the browser: the shared secret must stay on the server.
 * Retries with exponential backoff cover Hugging Face cold starts (PRD §18).
 */
export class MlUnavailableError extends Error {}

export function mlConfigured(): boolean {
  const env = serverEnv();
  return Boolean(env.ML_SERVICE_URL && env.ML_SERVICE_SECRET);
}

export async function mlFetch(path: string, init: { method?: string; body?: unknown; timeoutMs?: number; attempts?: number } = {}) {
  const env = serverEnv();
  if (!env.ML_SERVICE_URL || !env.ML_SERVICE_SECRET) throw new MlUnavailableError("ML service is not configured");
  const attempts = init.attempts ?? 3;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(new URL(path, env.ML_SERVICE_URL), {
        method: init.method ?? "POST",
        headers: { "content-type": "application/json", "x-ml-secret": env.ML_SERVICE_SECRET },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(init.timeoutMs ?? 15_000),
        cache: "no-store",
      });
      // 5xx and 429 are worth retrying (cold start, overload); 4xx are not.
      if (res.status >= 500 || res.status === 429) throw new Error(`ML service ${res.status}`);
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < attempts) await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
    }
  }
  throw new MlUnavailableError(lastError instanceof Error ? lastError.message : "ML service unavailable");
}

export type ProfileSnapshot = { full_name: string | null; dob: string | null; pan_masked: string | null; pan_hash: string | null };

/** Ask the ML service to analyse a report; it calls back with the result. */
export async function requestReportAnalysis(input: {
  reportId: string;
  fileUrl: string;
  mimeType: string;
  password?: string;
  profile: ProfileSnapshot;
  callbackUrl: string;
}) {
  const res = await mlFetch("/extract-report", {
    body: {
      report_id: input.reportId,
      file_url: input.fileUrl,
      mime_type: input.mimeType,
      password: input.password || null,
      profile: input.profile,
      callback_url: input.callbackUrl,
    },
    timeoutMs: 20_000,
  });
  if (res.status !== 202 && !res.ok) throw new MlUnavailableError(`ML service refused the job (${res.status})`);
}
