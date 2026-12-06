import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";

export const homeTabAtom = atomWithStorage<string>("home-tab", "recent");

export const lastHomeLocationAtom = atom("/home");

export const homeSectionPaths = [
  "/home",
  "/favorites",
  "/spaces",
  "/templates",
  "/search",
];
