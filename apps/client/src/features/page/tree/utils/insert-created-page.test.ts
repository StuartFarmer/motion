import { expect, it } from "vitest";
import { insertCreatedPage } from "./utils";

const parent = {
  id: "parent",
  name: "Parent",
  spaceId: "team",
  slugId: "p",
  parentPageId: null,
  hasChildren: false,
  position: "a0",
  children: [],
};
const child = { ...parent, id: "child", parentPageId: parent.id };

it("makes the first child visible and ignores a repeated create event", () => {
  const tree = insertCreatedPage([parent], parent.id, child, 0);
  expect(tree[0]).toMatchObject({ hasChildren: true, children: [child] });
  expect(insertCreatedPage(tree, parent.id, child, 0)).toBe(tree);
});

it("keeps an unloaded branch eligible to fetch all its children on expansion", () => {
  const roots = [{ ...parent, hasChildren: true }];
  expect(insertCreatedPage(roots, parent.id, child, 0)).toBe(roots);
});
