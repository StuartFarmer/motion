import type { JSONContent } from "@tiptap/core";

export function findTableBlock(
  node: JSONContent | string | undefined,
  blockId: string,
  pageId: string,
): JSONContent | undefined {
  if (!node || typeof node === "string") return;
  if (
    node.type === "subpages" &&
    (node.attrs?.layout === "table" || node.attrs?.layout === "board") &&
    (node.attrs.databaseId ?? pageId) === blockId
  )
    return node;
  for (const child of node.content ?? []) {
    const match = findTableBlock(child, blockId, pageId);
    if (match) return match;
  }
}

export function getFullPageTable(
  content?: JSONContent | string,
): JSONContent | undefined {
  if (
    !content ||
    typeof content === "string" ||
    content.type !== "doc" ||
    !Array.isArray(content.content)
  )
    return;
  return content.content.find(
    (node) =>
      node?.type === "subpages" &&
      node.attrs?.fullPage === true &&
      (node.attrs.layout === "table" || node.attrs.layout === "board"),
  );
}
