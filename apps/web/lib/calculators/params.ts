/**
 * Calculator inputs live in the URL (?amount=1000000&rate=10.5…) so any
 * result can be shared as a link (PRD §10). Values are clamped to each
 * field's range, so a hand-edited link can never produce nonsense.
 */
export type NumberField = { default: number; min: number; max: number; step: number };
export type FieldSpec = Record<string, NumberField>;
export type Values<S extends FieldSpec> = { [K in keyof S]: number };

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** Round to the field's step so sliders and URLs agree. */
export function snap(value: number, field: NumberField) {
  const stepped = Math.round(value / field.step) * field.step;
  return clamp(Number(stepped.toFixed(6)), field.min, field.max);
}

export function parseValues<S extends FieldSpec>(spec: S, params: URLSearchParams | Record<string, string | undefined>): Values<S> {
  const get = (k: string) => (params instanceof URLSearchParams ? params.get(k) : params[k]) ?? null;
  const out = {} as Values<S>;
  for (const key of Object.keys(spec) as (keyof S & string)[]) {
    const field = spec[key]!;
    const raw = get(key);
    const n = raw === null || raw.trim() === "" ? NaN : Number(raw);
    out[key] = (Number.isFinite(n) ? snap(n, field) : field.default) as Values<S>[typeof key];
  }
  return out;
}

export function toQuery<S extends FieldSpec>(spec: S, values: Values<S>): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(spec)) params.set(key, String(values[key as keyof S]));
  return params.toString();
}
