import { describe, expect, it } from "vitest";
import { msaCellColorClass, msaCellColorStyle, proteinGroups } from "./exportColors";

describe("neutral MSA render palette", () => {
  it("does not assign nucleotide meaning to protein or raw-unequal residues", () => {
    expect(msaCellColorStyle("A", "neutral")).toEqual(
      msaCellColorStyle("W", "neutral")
    );
    expect(msaCellColorClass("C", "neutral")).toBe(
      msaCellColorClass("M", "neutral")
    );
    expect(msaCellColorStyle("-", "neutral")).not.toEqual(
      msaCellColorStyle("A", "neutral")
    );
  });
});

it("uses matching residue classes in the matrix and image exports", () => {
  for (const group of proteinGroups) {
    for (const residue of group.residues) {
      expect(msaCellColorStyle(residue.toLowerCase(), "protein")).toEqual(group.style);
      expect(msaCellColorClass(residue, "protein")).toBe(group.className);
    }
  }
  expect(new Set(proteinGroups.map(group => group.style.background)).size).toBe(6);
  expect(msaCellColorStyle("-", "protein")).toEqual(msaCellColorStyle("-", "neutral"));
});
