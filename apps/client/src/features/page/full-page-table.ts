import type { JSONContent } from "@tiptap/core";
import { v4 as uuid } from "uuid";

export function createFullPageTable(title: string, description: string) {
  const content: JSONContent[] = [];
  if (description.trim()) {
    for (const line of description.trim().split(/\r?\n/)) {
      content.push({
        type: "paragraph",
        content: line ? [{ type: "text", text: line }] : [],
      });
    }
  }
  content.push({
    type: "subpages",
    attrs: { databaseId: uuid(), layout: "table", fullPage: true },
  });
  return { title: title.trim(), icon: "▦", content: { type: "doc", content } };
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
