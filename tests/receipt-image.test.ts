import { describe, expect, it } from "vitest";
import { wrapText } from "../lib/receipt-image";

const measure = (value: string) => value.length * 10;

describe("receipt image text wrapping", () => {
  it("wraps words to the maximum width", () => {
    expect(wrapText("aa bb cc dd", 50, measure)).toEqual(["aa bb", "cc dd"]);
  });

  it("keeps a single fitting word on one line", () => {
    expect(wrapText("Sneakers", 200, measure)).toEqual(["Sneakers"]);
  });

  it("breaks long words (e.g. control numbers) by character", () => {
    expect(wrapText("ZN26120861423022", 35, measure)).toEqual([
      "ZN2",
      "612",
      "086",
      "142",
      "302",
      "2",
    ]);
  });

  it("returns one empty line for blank text", () => {
    expect(wrapText("   ", 100, measure)).toEqual([""]);
  });

  it("packs following words after a broken long word", () => {
    expect(wrapText("abcdefghij rest", 45, measure)).toEqual([
      "abcd",
      "efgh",
      "ij",
      "rest",
    ]);
  });
});
