import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { TableMap } from "@tiptap/pm/tables";
import {
  acceptsPropertyValue,
  acceptsDefinition,
  convertPropertyValue,
  newChoices,
  pageField,
  readTableProperty,
  type PropertyValue,
  type RecordProperty,
} from "@docmost/editor-ext";

export function columnCells(table: Node, index: number) {
  const map = TableMap.get(table);
  return map
    .cellsInRect({ left: index, right: index + 1, top: 0, bottom: map.height })
    .map((offset) => ({ offset, cell: table.nodeAt(offset)! }));
}

function cellSource(cell: Node) {
  return cell.textBetween(0, cell.content.size, "\n", (node) =>
    node.type.name === "mathInline" || node.type.name === "mathBlock"
      ? `\\(${node.attrs.text}\\)`
      : "\uFFFC",
  );
}

// A scalar editor cannot preserve comments, links or embedded blocks when saving.
export function isScalarCell(cell: Node) {
  const block = cell.firstChild;
  return (
    cell.childCount === 1 &&
    block.type.name === "paragraph" &&
    !block.marks.length &&
    block.content.content.every(
      (inline) =>
        (inline.isText || inline.type.name === "mathInline") &&
        !inline.marks.length,
    )
  );
}

function parseValue(property: RecordProperty, source: string): PropertyValue {
  if (!source) return null;
  switch (property.kind) {
    case "checkbox":
      return /^(true|false)$/i.test(source)
        ? source.toLowerCase() === "true"
        : source;
    case "number":
      return convertPropertyValue("text", "number", source);
    case "person":
    case "relation":
    case "multi-select":
      try {
        const value = JSON.parse(source);
        if (Array.isArray(value) && value.every((v) => typeof v === "string"))
          return value;
      } catch {
        /* A pasted choice can be plain text. */
      }
      return [source];
    default:
      return source;
  }
}

function sourceText(value: PropertyValue) {
  return Array.isArray(value) ? JSON.stringify(value) : String(value ?? "");
}

export function storedCellValue(cell: Node, property: RecordProperty) {
  return parseValue(property, cellSource(cell));
}

export function writeColumn(
  editor: Editor,
  tablePos: number,
  index: number,
  expected: Node,
  property: RecordProperty,
) {
  if (
    !editor.isEditable ||
    editor.state.doc.nodeAt(tablePos) !== expected ||
    !acceptsDefinition(property)
  )
    return false;
  const map = TableMap.get(expected);
  for (let row = 0; row < map.height; row++) {
    if (expected.nodeAt(map.map[row * map.width + index])?.attrs.colspan !== 1)
      return false;
  }
  const cells = columnCells(expected, index);
  const choices = new Set(property.options);
  const changes = new Map<number, string>();
  for (const { offset, cell } of cells) {
    if (
      cell.type.name === "tableHeader" &&
      offset < expected.firstChild.nodeSize
    )
      continue;
    if (property.kind !== "text" && !isScalarCell(cell)) return false;
    const source = cellSource(cell);
    if (!source) continue;
    const old = readTableProperty(cell.attrs.columnProperty);
    if (
      old?.kind === property.kind &&
      (pageField(property.kind) || ["lookup", "rollup"].includes(property.kind))
    )
      continue;
    if (
      pageField(property.kind) ||
      ["lookup", "rollup"].includes(property.kind)
    )
      return false;
    if (
      old?.kind === "relation" &&
      property.kind === "relation" &&
      (old.settings?.targetPageId !== property.settings?.targetPageId ||
        old.settings?.targetBlockId !== property.settings?.targetBlockId)
    )
      return false;
    const previous = old && storedCellValue(cell, old);
    const value =
      !old || old.kind === "text"
        ? parseValue(property, source)
        : convertPropertyValue(old.kind, property.kind, previous);
    // Seed choices when converting a pasted text column, but don't revive a removed option.
    if (!old || old.kind !== property.kind) {
      for (const key of newChoices(property, value)) choices.add(key);
    }
    if (!acceptsPropertyValue({ ...property, options: [...choices] }, value))
      return false;
    if (
      old &&
      old.kind !== "text" &&
      JSON.stringify(previous) !== JSON.stringify(value)
    )
      changes.set(offset, sourceText(value));
  }
  const definition = { ...property, options: [...choices] };
  if (!acceptsDefinition(definition)) return false;
  const tr = editor.state.tr;
  for (const { offset, cell } of [...cells].reverse()) {
    const pos = tablePos + 1 + offset;
    tr.setNodeAttribute(pos, "columnProperty", definition);
    if (changes.has(offset)) {
      const text = changes.get(offset);
      tr.replaceWith(
        pos + 1,
        pos + cell.nodeSize - 1,
        editor.schema.nodes.paragraph.create(
          cell.firstChild.attrs,
          text ? editor.schema.text(text) : null,
        ),
      );
    }
  }
  editor.view.dispatch(tr);
  return true;
}

export function commitInlineCell(
  editor: Editor,
  pos: number,
  property: RecordProperty,
  next: PropertyValue,
  previous: PropertyValue,
) {
  const { doc, tr, schema } = editor.state;
  const cell = doc.nodeAt(pos);
  if (
    !editor.isEditable ||
    !cell ||
    !isScalarCell(cell) ||
    cell.attrs.columnProperty?.id !== property.id ||
    cell.attrs.columnProperty.revision !== property.revision ||
    JSON.stringify(storedCellValue(cell, property)) !== JSON.stringify(previous)
  )
    throw new Error("Cell changed");
  const extra = newChoices(property, next);
  const updated = { ...property, options: [...property.options, ...extra] };
  if (!acceptsDefinition(updated) || !acceptsPropertyValue(updated, next))
    throw new Error("Invalid cell value");
  if (extra.length) {
    const row = doc.resolve(pos);
    const table = row.node(-1);
    const start = row.start(-1);
    for (const { offset } of columnCells(
      table,
      TableMap.get(table).colCount(pos - start),
    )) {
      tr.setNodeAttribute(start + offset, "columnProperty", {
        ...updated,
        revision: property.revision + 1,
      });
    }
  }
  const text = sourceText(next);
  tr.replaceWith(
    pos + 1,
    pos + cell.nodeSize - 1,
    schema.nodes.paragraph.create(
      cell.firstChild.attrs,
      text ? schema.text(text) : null,
    ),
  );
  editor.view.dispatch(tr);
}
