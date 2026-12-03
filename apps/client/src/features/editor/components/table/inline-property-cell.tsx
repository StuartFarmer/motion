import { useTranslation } from "react-i18next";
import { useContext } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  isModelProperty,
  isRelationValue,
  pageField,
  readTableProperty,
  type PropertyValue,
} from "@docmost/editor-ext";
import api from "@/lib/api-client";
import { getUserProfile } from "@/features/user/services/user-service";
import { PagesByLabelContext } from "../pages-by-label/pages-by-label-context";
import { PropertyCell } from "../subpages/database-properties";
import type { LinkedRecords } from "../subpages/property-model";
import { commitInlineCell, storedCellValue } from "./table-properties";

export function InlinePropertyCell({
  editor,
  getPos,
}: {
  editor: Editor;
  getPos: () => number | undefined;
}) {
  const { t } = useTranslation();
  const pageId = useContext(PagesByLabelContext)?.pageId;
  const state = useEditorState({
    editor,
    selector: ({ editor }) => {
      const pos = getPos();
      if (pos == null || pos <= 0 || pos > editor.state.doc.content.size)
        return null;
      const cell = editor.state.doc.nodeAt(pos - 1);
      const property = readTableProperty(cell?.attrs.columnProperty);
      if (!property) return null;
      const resolved = editor.state.doc.resolve(pos - 1);
      const row = resolved.parent;
      const source = pageField(property.kind);
      const value = source
        ? (row.attrs[source] ?? null)
        : storedCellValue(cell, property);
      let relation = property.kind === "relation" ? property : null;
      let ids = relation && isRelationValue(value) ? value : [];
      if (property.kind === "lookup" || property.kind === "rollup") {
        row.forEach((other) => {
          const p = readTableProperty(other.attrs.columnProperty);
          if (
            p?.kind !== "relation" ||
            p.id !== property.settings?.relationPropertyId
          )
            return;
          relation = p;
          const linked = storedCellValue(other, p);
          if (isRelationValue(linked)) ids = linked;
        });
      }
      return {
        property,
        value,
        relation,
        ids,
        rowNumber: resolved.index(-1) + 1,
        editable: editor.isEditable,
      };
    },
  });
  const kind = state?.property.kind;
  const derived =
    state?.property.kind === "lookup" || state?.property.kind === "rollup"
      ? state.property
      : null;
  const request = {
    pageId,
    ...(state?.relation?.settings && {
      targetPageId: state.relation.settings.targetPageId,
      targetBlockId: state.relation.settings.targetBlockId,
    }),
    ids: state?.ids,
    ...(derived && {
      kind,
      targetPropertyId: derived.settings?.targetPropertyId,
      operation: derived.settings?.operation,
    }),
  };
  const model = useQuery({
    queryKey: ["inline-model-value", request],
    queryFn: async () =>
      (
        await api.post<{ value: PropertyValue; linkedRecords: LinkedRecords }>(
          "/team-databases/inline-model-value",
          request,
        )
      ).data,
    enabled: !!pageId && !!state?.relation && !!state.ids.length,
  });
  const personIds =
    pageId &&
    (kind === "person" || kind === "created-by" || kind === "edited-by")
      ? Array.isArray(state.value)
        ? state.value
        : typeof state.value === "string"
          ? [state.value]
          : []
      : [];
  const users = useQueries({
    queries: personIds.map((id) => ({
      queryKey: ["user-profile", id],
      queryFn: () => getUserProfile(id),
      retry: false,
    })),
  });
  if (!state) return null;
  let value = state.value;
  if (derived)
    value =
      model.data?.value ??
      (kind === "rollup" &&
      state.property.settings?.operation === "count" &&
      !state.ids.length
        ? 0
        : null);
  const people = Object.fromEntries(
    users.flatMap(({ data }) => (data ? [[data.id, data.name]] : [])),
  );
  return (
    <PropertyCell
      pageId={pageId}
      blockId={pageId}
      title={t("Row {{number}}", { number: state.rowNumber })}
      property={state.property}
      value={value}
      editable={state.editable && (!isModelProperty(kind) || !!pageId)}
      linkedRecords={model.data?.linkedRecords}
      people={people}
      onCommit={async (next, previous) => {
        const pos = getPos();
        if (pos == null) throw new Error("Cell removed");
        commitInlineCell(editor, pos - 1, state.property, next, previous);
      }}
    />
  );
}
