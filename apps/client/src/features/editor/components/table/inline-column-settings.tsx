import { Button, NativeSelect, Stack, Text } from "@mantine/core";
import { modals } from "@mantine/modals";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import {
  acceptsDefinition,
  changePropertyKind,
  isModelProperty,
  propertyKinds,
  propertyTypes,
  readTableProperty,
  type PropertyDefinition,
  type PropertyKind,
  type RecordProperty,
} from "@docmost/editor-ext";
import { PropertyDefinitionSettings } from "../subpages/database-properties";
import { columnCells, writeColumn } from "./table-properties";

export function InlineColumnSettings({
  editor,
  table,
  tablePos,
  index,
  pageId,
}: {
  editor: Editor;
  table: Node;
  tablePos: number;
  index: number;
  pageId?: string;
}) {
  const { t } = useTranslation();
  const cells = columnCells(table, index);
  const old = cells
    .map(({ cell }) => readTableProperty(cell.attrs.columnProperty))
    .find(Boolean);
  const [id] = useState(() => old?.id ?? crypto.randomUUID());
  const first = cells[0]?.cell;
  const name =
    (first?.type.name === "tableHeader" && first.textContent) || t("Column");
  const [definition, setDefinition] = useState<PropertyDefinition>(
    old || { kind: "text", options: [] },
  );
  const [error, setError] = useState(false);
  const properties = new Map<string, RecordProperty>();
  table.forEach((row) =>
    row.forEach((cell) => {
      const property = readTableProperty(cell.attrs.columnProperty);
      if (property && property.id !== id) properties.set(property.id, property);
    }),
  );
  const usedBy = [...properties.values()].some(
    (p) =>
      (p.kind === "lookup" || p.kind === "rollup") &&
      p.settings?.relationPropertyId === id,
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (
          writeColumn(editor, tablePos, index, table, {
            ...definition,
            id,
            name,
            revision: (old?.revision ?? 0) + 1,
          } as RecordProperty)
        )
          modals.close("inline-column-settings");
        else setError(true);
      }}
    >
      <Stack gap="sm">
        <NativeSelect
          label={t("Property type")}
          value={definition.kind}
          onChange={(event) => {
            setError(false);
            setDefinition(
              changePropertyKind(
                old ?? definition,
                event.currentTarget.value as PropertyKind,
              ),
            );
          }}
        >
          {propertyKinds.map((kind) => (
            <option
              key={kind}
              value={kind}
              disabled={
                (isModelProperty(kind) && !pageId) ||
                (usedBy && kind !== "relation")
              }
            >
              {t(propertyTypes[kind].label)}
            </option>
          ))}
        </NativeSelect>
        <PropertyDefinitionSettings
          pageId={pageId}
          blockId={pageId}
          definition={definition}
          properties={[...properties.values()]}
          setDefinition={setDefinition}
        />
        {error && (
          <Text role="alert" size="sm" c="red">
            {t("The column changed or contains values this type cannot hold.")}
          </Text>
        )}
        <Button type="submit" disabled={!acceptsDefinition(definition)}>
          {t("Save column")}
        </Button>
      </Stack>
    </form>
  );
}
