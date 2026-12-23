import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { ReactRenderer } from "@tiptap/react";
import { TableMap } from "@tiptap/pm/tables";
import { isHistoryTransaction } from "@tiptap/pm/history";
import { Mapping } from "@tiptap/pm/transform";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import { getDefaultStore } from "jotai";
import { currentUserAtom } from "@/features/user/atoms/current-user-atom";
import {
  acceptsPropertyValue,
  readTableProperty,
  type RecordProperty,
} from "@docmost/editor-ext";
import type { Node } from "@tiptap/pm/model";
import { InlinePropertyCell } from "./inline-property-cell";
import { isScalarCell, storedCellValue } from "./table-properties";

const key = new PluginKey<DecorationSet>("inlineTableProperties");

function cellBoundary(doc: Node, pos: number, end: boolean) {
  const resolved = doc.resolve(pos);
  for (let depth = resolved.depth; depth > 0; depth--) {
    if (["tableCell", "tableHeader"].includes(resolved.node(depth).type.name))
      return end ? resolved.after(depth) : resolved.before(depth);
  }
  return pos;
}

function hasTypedColumns(table: Node | null) {
  return (
    table?.type.name === "table" &&
    table.firstChild?.content.content.some((cell) => cell.attrs.columnProperty)
  );
}

export const InlineTableProperties = Extension.create({
  name: "inlineTableProperties",
  addProseMirrorPlugins() {
    const editor = this.editor;
    function decorations(doc: Node, from: number, to: number) {
      const result: Decoration[] = [];
      doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name !== "tableCell" && node.type.name !== "tableHeader")
          return true;
        if (
          node.type.name === "tableHeader" &&
          doc.resolve(pos).index(-1) === 0
        )
          return false;
        const property = readTableProperty(node.attrs.columnProperty);
        if (!property || property.kind === "text") return false;
        // A pasted incompatible value remains editable in its native cell.
        if (!isScalarCell(node)) return false;
        if (
          node.firstChild.content.size &&
          !acceptsPropertyValue(property, storedCellValue(node, property))
        )
          return false;
        result.push(
          Decoration.node(pos, pos + node.nodeSize, {
            class: "inline-property-cell",
            contenteditable: "false",
          }),
        );
        let renderer: ReactRenderer;
        result.push(
          Decoration.widget(
            pos + 1,
            (_, getPos) => {
              renderer = new ReactRenderer(InlinePropertyCell, {
                editor,
                props: { editor, getPos },
              });
              renderer.element.classList.add("inline-property-control");
              return renderer.element;
            },
            {
              key: property.id,
              side: -1,
              ignoreSelection: true,
              stopEvent: () => true,
              destroy: () => renderer?.destroy(),
            },
          ),
        );
        return false;
      });
      return result;
    }
    return [
      new Plugin({
        key,
        state: {
          init: (_, { doc }) =>
            DecorationSet.create(doc, decorations(doc, 0, doc.content.size)),
          apply(tr, previous) {
            if (!tr.docChanged) return previous;
            const mapped = previous.map(tr.mapping, tr.doc);
            const start = tr.before.content.findDiffStart(tr.doc.content);
            if (start == null) return mapped;
            const end = tr.before.content.findDiffEnd(tr.doc.content).b;
            const from = cellBoundary(tr.doc, start, false);
            const to = cellBoundary(tr.doc, Math.max(start, end), true);
            const changed = mapped
              .find(from, to)
              .filter((d) => d.from >= from && d.to <= to);
            return mapped
              .remove(changed)
              .add(tr.doc, decorations(tr.doc, from, to));
          },
        },
        props: { decorations: (state) => key.getState(state) },
        appendTransaction(transactions, oldState, state) {
          if (
            !editor.isEditable ||
            !transactions.some((tr) => tr.docChanged) ||
            transactions.some(
              (tr) => isChangeOrigin(tr) || isHistoryTransaction(tr),
            )
          )
            return;
          const from = oldState.doc.content.findDiffStart(state.doc.content);
          if (from == null) return;
          const to = Math.max(
            from,
            oldState.doc.content.findDiffEnd(state.doc.content).b,
          );
          const mapping = new Mapping();
          transactions.forEach((tr) => mapping.appendMapping(tr.mapping));
          const before = mapping.invert();
          const tr = state.tr;
          const now = new Date().toISOString();
          const userId =
            getDefaultStore().get(currentUserAtom)?.user.id ?? null;
          state.doc.nodesBetween(from, to, (table, tablePos) => {
            if (table.type.name !== "table") return true;
            const oldTable = oldState.doc.nodeAt(before.map(tablePos));
            if (!hasTypedColumns(table) && !hasTypedColumns(oldTable))
              return false;
            const map = TableMap.get(table);
            const columns = new Map<number, RecordProperty | null>();
            // PM inserts empty cells. Read peers at their current positions so column moves carry their types.
            function columnProperty(col: number) {
              if (!columns.has(col)) {
                let property: RecordProperty | null = null;
                for (let r = 0; r < map.height && !property; r++) {
                  const peer = table.nodeAt(map.map[r * map.width + col]);
                  if (peer.attrs.colspan === 1)
                    property = readTableProperty(peer.attrs.columnProperty);
                }
                columns.set(col, property);
              }
              return columns.get(col);
            }
            const start = tablePos + 1;
            table.nodesBetween(
              Math.min(table.content.size, Math.max(0, from - start)),
              Math.max(0, Math.min(table.content.size, to - start)),
              (row, offset) => {
                if (row.type.name !== "tableRow") return false;
                const pos = start + offset;
                const oldPos = before.mapResult(pos, 1);
                const oldRow =
                  !oldPos.deleted && oldState.doc.nodeAt(oldPos.pos);
                if (oldRow === row) return false;
                let typed = false;
                row.forEach((cell, cellOffset) => {
                  if (cell.attrs.colspan !== 1) return;
                  const cellPos = offset + 1 + cellOffset;
                  const col = map.colCount(cellPos);
                  const property = columnProperty(col);
                  if (property) typed = true;
                  if (
                    property &&
                    (cell.attrs.columnProperty?.id !== property.id ||
                      cell.attrs.columnProperty.revision !== property.revision)
                  ) {
                    tr.setNodeAttribute(
                      start + cellPos,
                      "columnProperty",
                      property,
                    );
                  }
                });
                if (!typed) return false;
                if (
                  !row.attrs.createdAt &&
                  (!oldRow || oldRow.type !== row.type)
                ) {
                  tr.setNodeAttribute(pos, "createdAt", now);
                  tr.setNodeAttribute(pos, "creatorId", userId);
                }
                tr.setNodeAttribute(pos, "updatedAt", now);
                tr.setNodeAttribute(pos, "lastUpdatedById", userId);
                return false;
              },
            );
            return false;
          });
          return tr.docChanged ? tr : undefined;
        },
      }),
    ];
  },
});
