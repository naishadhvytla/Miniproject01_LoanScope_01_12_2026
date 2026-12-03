import { describe, expect, it } from "vitest";
import { searchTerms } from "./search";

describe("searchTerms", () => {
  it("keeps meaningful words only, safe for to_tsquery", () => {
    expect(searchTerms("What is FOIR and why does it matter?")).toEqual(["foir", "matter"]);
    expect(searchTerms("x' | & ! (drop) table--")).toEqual(["drop", "table"]);
    expect(searchTerms("")).toEqual([]);
  });
});
