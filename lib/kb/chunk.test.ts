import { describe, expect, it } from "vitest";
import { chunkMarkdown, slugify } from "./chunk";

describe("chunkMarkdown", () => {
  it("makes one chunk per section, keeping the heading", () => {
    const { title, chunks } = chunkMarkdown("# Guide\n\nIntro text.\n\n## EMI\n\nEMI is a fixed payment.\n\n## FOIR\n\nFOIR is a ratio.");
    expect(title).toBe("Guide");
    expect(chunks).toEqual([
      { heading: "Guide", content: "Intro text." },
      { heading: "EMI", content: "EMI is a fixed payment." },
      { heading: "FOIR", content: "FOIR is a ratio." },
    ]);
  });

  it("splits long sections on paragraphs", () => {
    const para = "word ".repeat(200).trim();
    const { chunks } = chunkMarkdown(`# T\n\n## Long\n\n${para}\n\n${para}\n\n${para}`);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.heading === "Long" && c.content.length <= 2400)).toBe(true);
  });

  it("slugifies titles", () => {
    expect(slugify("RBI Fair Practices — summary!")).toBe("rbi-fair-practices-summary");
  });
});
