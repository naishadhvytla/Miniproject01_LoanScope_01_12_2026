"use client";

import { useEffect, useRef, useState } from "react";
import { parseValues, snap, toQuery, type FieldSpec, type Values } from "@/lib/calculators/params";

/**
 * Calculator state that mirrors itself into the URL (replaceState, debounced)
 * so the address bar is always a shareable link to the current result.
 */
export function useCalculatorState<S extends FieldSpec>(spec: S, initial: Record<string, string | undefined>) {
  const [values, setValues] = useState<Values<S>>(() => parseValues(spec, initial));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const url = `${window.location.pathname}?${toQuery(spec, values)}`;
      window.history.replaceState(window.history.state, "", url);
    }, 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [spec, values]);

  const set = (key: keyof S & string, value: number) =>
    setValues((prev) => ({ ...prev, [key]: snap(value, spec[key]!) }));

  return { values, set };
}
