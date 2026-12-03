import { Fragment, Slice, type Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";

export function tableDescription(doc: Node) {
  let offset = 0;
  let lines: string[] = [];
  let from = 0;
  for (const node of doc.content.content) {
    if (
      node.type.name === "subpages" &&
      node.attrs.fullPage &&
      (node.attrs.layout === "table" || node.attrs.layout === "board")
    ) {
      return {
        from,
        to: offset,
        lines,
        text: lines.join("\n"),
        blockId: node.attrs.databaseId,
      };
    }
    offset += node.nodeSize;
    if (
      node.type.name === "paragraph" &&
      node.content.content.every(
        (child) => child.isText || child.type.name === "hardBreak",
      )
    ) {
      lines.push(node.textBetween(0, node.content.size, "", "\n"));
    } else {
      from = offset;
      lines = [];
    }
  }
}

export function changeTableDescription(
  tr: Transaction,
  original: NonNullable<ReturnType<typeof tableDescription>>,
  text: string,
): boolean {
  const current = tableDescription(tr.doc);
  if (!current || current.blockId !== original.blockId) return false;
  if (current.text === text) return true;
  if (current.text !== original.text) return false;

  const { schema } = tr.doc.type;
  function paragraphs(value: string) {
    return Fragment.from(
      value
        .split("\n")
        .map((line) =>
          schema.nodes.paragraph.create(null, line ? schema.text(line) : null),
        ),
    );
  }
  if (current.from === current.to || text === "") {
    tr.replaceWith(
      current.from,
      current.to,
      text ? paragraphs(text) : Fragment.empty,
    );
    return true;
  }

  // Replace only the changed text so marks and untouched paragraphs survive a settings edit.
  const before = current.text;
  let start = 0;
  let end = 0;
  while (
    start < before.length &&
    start < text.length &&
    before[start] === text[start]
  )
    start++;
  while (
    end < before.length - start &&
    end < text.length - start &&
    before[before.length - end - 1] === text[text.length - end - 1]
  )
    end++;
  function position(index: number) {
    // A paragraph boundary occupies two document positions; an inline hard break occupies one.
    let pos = current.from + 1;
    for (const line of current.lines) {
      if (index <= line.length) break;
      index -= line.length + 1;
      pos += line.length + 2;
    }
    return pos + index;
  }
  const insert = text.slice(start, text.length - end);
  const from = position(start);
  const to = position(before.length - end);
  if (insert.includes("\n")) {
    tr.replace(from, to, new Slice(paragraphs(insert), 1, 1));
  } else {
    tr.insertText(insert, from, to);
  }
  return true;
}
