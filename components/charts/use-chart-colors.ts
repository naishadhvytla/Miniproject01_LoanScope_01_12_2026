"use client";

import { useEffect, useState } from "react";

/**
 * Recharts paints SVG attributes, which cannot read CSS variables reliably,
 * so we resolve the theme's chart tokens to real colours and refresh them
 * when the light/dark preference changes. Palette validated in M3 (see
 * globals.css comments).
 */
export type ChartColors = { c1: string; c2: string; c3: string; grid: string; axis: string; surface: string; text: string };

const FALLBACK: ChartColors = {
  c1: "#00a878", c2: "#d49b27", c3: "#3b6fd4", grid: "#eceff3", axis: "#5b6475", surface: "#ffffff", text: "#0b192c",
};

function read(): ChartColors {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => s.getPropertyValue(name).trim() || fallback;
  return {
    c1: v("--chart-1", FALLBACK.c1),
    c2: v("--chart-2", FALLBACK.c2),
    c3: v("--chart-3", FALLBACK.c3),
    grid: v("--chart-grid", FALLBACK.grid),
    axis: v("--chart-axis", FALLBACK.axis),
    surface: v("--surface", FALLBACK.surface),
    text: v("--foreground", FALLBACK.text),
  };
}

export function useChartColors(): ChartColors {
  const [colors, setColors] = useState<ChartColors>(FALLBACK);
  useEffect(() => {
    setColors(read());
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setColors(read());
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return colors;
}
