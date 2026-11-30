import {
  Button,
  Group,
  NativeSelect,
  Paper,
  Stack,
  Table,
  Text,
  TextInput,
} from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  NodeViewWrapper,
  useEditorState,
  type NodeViewProps,
} from "@tiptap/react";
import { useAtomValue } from "jotai";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { pageEditorBindingAtom } from "@/features/editor/atoms/editor-atoms";
import { buildPageUrl } from "@/features/page/page.utils";
import { useCreatePageMutation } from "@/features/page/queries/page-query";
import {
  getAllSidebarPages,
  updatePage,
} from "@/features/page/services/page-service";
import type { IPage, RecordStatus } from "@/features/page/types/page.types";
import { PagesByLabelContext } from "../pages-by-label/pages-by-label-context";
import type { RecordProperty } from "@docmost/editor-ext";
import {
  displayValue,
  getDatabaseProperties,
  PropertyCell,
  PropertySettings,
} from "./database-properties";
import classes from "./subpages.module.css";

type Layout = "table" | "board";
const statuses: Record<RecordStatus, string> = {
  todo: "To do",
  "in-progress": "In progress",
  done: "Done",
};
const statusKeys = Object.keys(statuses) as RecordStatus[];
const dragType = "application/x-docmost-record";

export default function PageDatabaseBlock({
  editor,
  layout,
}: NodeViewProps & { layout: Layout }) {
  const host = useContext(PagesByLabelContext);
  const binding = useAtomValue(pageEditorBindingAtom);
  const editorEditable = useEditorState({
    editor,
    selector: ({ editor }) => editor.isEditable,
  });
  const editable =
    binding?.editor === editor ? binding.editable : editorEditable;
  return (
    <NodeViewWrapper contentEditable={false} data-type="page-database">
      {host?.pageId && host.spaceId && (
        <PageDatabase
          key={host.pageId}
          pageId={host.pageId}
          spaceId={host.spaceId}
          defaultLayout={layout}
          editable={editable}
        />
      )}
    </NodeViewWrapper>
  );
}

function AddRecord({
  create,
  pending,
}: {
  create: (title: string) => Promise<unknown>;
  pending: boolean;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (!title.trim() || pending) return;
        try {
          await create(title.trim());
          setTitle("");
        } catch {
          // The page creation mutation displays the error. Preserve the draft.
        }
      }}
    >
      <Group gap="xs" wrap="nowrap">
        <TextInput
          size="xs"
          placeholder={t("Record title")}
          aria-label={t("Record title")}
          value={title}
          disabled={pending}
          onChange={(event) => setTitle(event.currentTarget.value)}
        />
        <Button
          type="submit"
          size="xs"
          variant="light"
          disabled={!title.trim() || pending}
        >
          {t("Add")}
        </Button>
      </Group>
    </form>
  );
}

export function PageDatabase({
  pageId,
  spaceId,
  defaultLayout,
  editable,
}: {
  pageId: string;
  spaceId: string;
  defaultLayout: Layout;
  editable: boolean;
}) {
  const { t } = useTranslation();
  const { spaceSlug } = useParams();
  const client = useQueryClient();
  const [layout, setLayout] = useState(defaultLayout);
  const [columnDialog, setColumnDialog] = useState<
    RecordProperty | "new" | null
  >(null);
  const queryKey = ["page-database", spaceId, pageId];
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const [result, { properties, cells }] = await Promise.all([
        getAllSidebarPages({ pageId }),
        getDatabaseProperties(pageId),
      ]);
      return {
        records: result.pages.flatMap((page) => page.items),
        properties,
        values: Object.fromEntries(
          cells.map(
            (cell) =>
              [cell.recordId + "/" + cell.propertyId, cell.value] as const,
          ),
        ),
      };
    },
    refetchInterval: 5000,
  });
  const create = useCreatePageMutation();
  const refresh = () => client.invalidateQueries({ queryKey });
  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: RecordStatus }) =>
      updatePage({ pageId: id, recordStatus: status }),
    onSettled: refresh,
  });
  const records = query.data?.records ?? [];
  const properties = query.data?.properties ?? [];
  const cellValue = (recordId: string, propertyId: string) =>
    query.data?.values[recordId + "/" + propertyId] ?? null;

  function setStatus(record: IPage, status: RecordStatus) {
    if (
      editable &&
      record.canEdit &&
      !move.isPending &&
      record.recordStatus !== status
    ) {
      move.mutate({ id: record.id, status });
    }
  }

  function statusControl(record: IPage) {
    const status = record.recordStatus ?? "todo";
    return editable && record.canEdit ? (
      <NativeSelect
        size="xs"
        value={status}
        disabled={move.isPending}
        aria-label={t("Status for {{title}}", {
          title: record.title || t("Untitled"),
        })}
        data={statusKeys.map((value) => ({ value, label: t(statuses[value]) }))}
        onChange={(event) =>
          setStatus(record, event.currentTarget.value as RecordStatus)
        }
      />
    ) : (
      <Text size="sm">{t(statuses[status])}</Text>
    );
  }

  function recordLink(record: IPage) {
    return (
      <Link
        draggable={false}
        to={buildPageUrl(spaceSlug, record.slugId, record.title)}
      >
        {record.title || t("Untitled")}
      </Link>
    );
  }

  function addRecord(status: RecordStatus) {
    return (
      editable && (
        <AddRecord
          pending={create.isPending}
          create={async (title) => {
            await create.mutateAsync({
              spaceId,
              parentPageId: pageId,
              title,
              recordStatus: status,
            });
            await refresh();
          }}
        />
      )
    );
  }

  if (query.isError) {
    return (
      <Button color="red" variant="subtle" onClick={() => query.refetch()}>
        {t("Could not load records. Retry")}
      </Button>
    );
  }

  return (
    <Stack gap="sm" my="md" data-database-controls>
      <Group gap="xs" aria-label={t("Database view")} role="group">
        {(["table", "board"] as const).map((view) => (
          <Button
            key={view}
            size="xs"
            aria-pressed={layout === view}
            variant={layout === view ? "light" : "subtle"}
            onClick={() => setLayout(view)}
          >
            {view === "table" ? t("Table") : t("Board")}
          </Button>
        ))}
      </Group>
      {move.isError && (
        <Text role="alert" c="red">
          {t("Could not update status")}
        </Text>
      )}
      {query.isPending ? (
        <Text>{t("Loading…")}</Text>
      ) : layout === "table" ? (
        <>
          <div style={{ overflowX: "auto" }}>
            <Table aria-label={t("Records")}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>{t("Title")}</Table.Th>
                  <Table.Th>{t("Status")}</Table.Th>
                  {properties.map((property) => (
                    <Table.Th key={property.id}>
                      {editable ? (
                        <Button
                          variant="subtle"
                          size="compact-sm"
                          color="gray"
                          title={t("Edit column")}
                          onClick={() => setColumnDialog(property)}
                        >
                          {property.name}
                        </Button>
                      ) : (
                        property.name
                      )}
                    </Table.Th>
                  ))}
                  {editable && (
                    <Table.Th>
                      <Button
                        variant="light"
                        size="compact-xs"
                        onClick={() => setColumnDialog("new")}
                      >
                        {t("Add column")}
                      </Button>
                    </Table.Th>
                  )}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {records.map((record) => (
                  <Table.Tr key={record.id}>
                    <Table.Td>{recordLink(record)}</Table.Td>
                    <Table.Td>{statusControl(record)}</Table.Td>
                    {properties.map((property) => (
                      <Table.Td key={property.id + "/" + property.revision}>
                        <PropertyCell
                          pageId={pageId}
                          recordId={record.id}
                          title={record.title}
                          property={property}
                          value={cellValue(record.id, property.id)}
                          editable={editable && record.canEdit}
                          refresh={refresh}
                        />
                      </Table.Td>
                    ))}
                    {editable && <Table.Td />}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </div>
          {editable && columnDialog && (
            <PropertySettings
              pageId={pageId}
              property={columnDialog === "new" ? undefined : columnDialog}
              close={() => setColumnDialog(null)}
              refresh={refresh}
            />
          )}
          {addRecord("todo")}
        </>
      ) : (
        <div className={classes.board}>
          {statusKeys.map((status) => (
            <section
              key={status}
              aria-label={t(statuses[status])}
              onDragOver={(event) => {
                if (editable && event.dataTransfer.types.includes(dragType)) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              onDrop={(event) => {
                if (!event.dataTransfer.types.includes(dragType)) return;
                event.preventDefault();
                event.stopPropagation();
                const id = event.dataTransfer.getData(dragType);
                const record = records.find((item) => item.id === id);
                if (record) setStatus(record, status);
              }}
            >
              <Text fw={600} size="sm">
                {t(statuses[status])}
              </Text>
              {records
                .filter((record) => (record.recordStatus ?? "todo") === status)
                .map((record) => (
                  <Paper
                    key={record.id}
                    withBorder
                    p="xs"
                    draggable={editable && record.canEdit}
                    onDragStart={(event) => {
                      event.stopPropagation();
                      event.dataTransfer.setData(dragType, record.id);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                  >
                    {recordLink(record)}
                    {properties.map((property) => {
                      const value = cellValue(record.id, property.id);
                      return (
                        value !== null && (
                          <Text key={property.id} size="xs" c="dimmed">
                            {property.name} · {displayValue(value)}
                          </Text>
                        )
                      );
                    })}
                    {editable && record.canEdit && statusControl(record)}
                  </Paper>
                ))}
              {addRecord(status)}
            </section>
          ))}
        </div>
      )}
    </Stack>
  );
}
