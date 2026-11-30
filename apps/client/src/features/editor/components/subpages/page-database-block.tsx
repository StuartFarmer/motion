import {
  Button,
  Group,
  VisuallyHidden,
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
import { useContext, useRef, useState } from "react";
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
import {
  displayValue,
  getDatabaseProperties,
  PropertyCell,
  PropertyHeader,
  PropertyIcon,
} from "./database-properties";
import styles from "./database.module.css";
import {
  IconPlus,
  IconLayoutKanban,
  IconTable,
  IconArrowsLeftRight,
} from "@tabler/icons-react";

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
  layout,
}: {
  layout: Layout;
  create: (title: string) => Promise<unknown>;
  pending: boolean;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  const [opened, setOpened] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    setOpened(false);
    setTitle("");
    requestAnimationFrame(() => trigger.current?.focus());
  }
  if (!opened)
    return (
      <button
        type="button"
        ref={trigger}
        className={layout === "board" ? styles.newPage : styles.newButton}
        onClick={() => setOpened(true)}
      >
        <IconPlus size={15} aria-hidden="true" />
        {t(layout === "board" ? "New page" : "New")}
      </button>
    );
  return (
    <form
      onKeyDown={(event) => {
        if (event.key === "Escape" && !pending) {
          event.stopPropagation();
          close();
        }
      }}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!title.trim() || pending) return;
        try {
          await create(title.trim());
          close();
        } catch {
          // The page creation mutation displays the error. Preserve the draft.
        }
      }}
    >
      <Group gap="xs" wrap="nowrap">
        <TextInput
          size="xs"
          autoFocus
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
  const [drag, setDrag] = useState<{
    id: string;
    over: RecordStatus | null;
  } | null>(null);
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
      (record.recordStatus ?? "todo") !== status
    ) {
      move.mutate({ id: record.id, status });
    }
  }

  function statusOf(record: IPage) {
    return move.isPending && move.variables?.id === record.id
      ? move.variables.status
      : (record.recordStatus ?? "todo");
  }

  function statusControl(record: IPage, compact = false) {
    const status = statusOf(record);
    const label = t("Status for {{title}}", {
      title: record.title || t("Untitled"),
    });
    return (
      <span
        className={compact ? styles.cardMove : styles.statusTag}
        data-state={status}
        title={compact ? label : undefined}
      >
        {compact ? (
          <IconArrowsLeftRight size={14} aria-hidden="true" />
        ) : (
          t(statuses[status])
        )}
        {editable && record.canEdit && (
          <select
            aria-label={label}
            value={status}
            disabled={move.isPending}
            onChange={(event) =>
              setStatus(record, event.currentTarget.value as RecordStatus)
            }
          >
            {statusKeys.map((key) => (
              <option key={key} value={key}>
                {t(statuses[key])}
              </option>
            ))}
          </select>
        )}
      </span>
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
          layout={layout}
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
      <div className={styles.toolbar}>
        <Group gap={3} aria-label={t("Database view")} role="group">
          {(["table", "board"] as const).map((view) => (
            <button
              type="button"
              key={view}
              className={styles.viewTab}
              aria-pressed={layout === view}
              onClick={() => {
                setDrag(null);
                setLayout(view);
              }}
            >
              {view === "table" ? (
                <IconTable size={15} />
              ) : (
                <IconLayoutKanban size={15} />
              )}
              {view === "table" ? t("Table") : t("Board")}
            </button>
          ))}
        </Group>
        {layout === "table" && query.isSuccess && addRecord("todo")}
      </div>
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
            <Table className={styles.grid} aria-label={t("Records")}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>
                    <span className={styles.readHeader}>
                      <PropertyIcon kind="text" />
                      {t("Title")}
                    </span>
                  </Table.Th>
                  <Table.Th>
                    <span className={styles.readHeader}>
                      <PropertyIcon kind="select" />
                      {t("Status")}
                    </span>
                  </Table.Th>
                  {properties.map((property) => (
                    <Table.Th key={property.id}>
                      {editable ? (
                        <PropertyHeader
                          property={property}
                          pageId={pageId}
                          refresh={refresh}
                        />
                      ) : (
                        <span className={styles.readHeader}>
                          <PropertyIcon kind={property.kind} />
                          {property.name}
                        </span>
                      )}
                    </Table.Th>
                  ))}
                  {editable && (
                    <Table.Th data-add-column>
                      <PropertyHeader pageId={pageId} refresh={refresh} />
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
        </>
      ) : (
        <div className={styles.board}>
          {statusKeys.map((status) => {
            const lane = records.filter(
              (record) => statusOf(record) === status,
            );
            const over = editable && drag?.over === status;
            const cards = over
              ? records.filter(
                  (record) =>
                    statusOf(record) === status || record.id === drag.id,
                )
              : lane;
            return (
              <section
                key={status}
                aria-label={t(statuses[status])}
                data-state={status}
                data-over={over || undefined}
                onDragOver={(event) => {
                  if (
                    !drag ||
                    !editable ||
                    move.isPending ||
                    !event.dataTransfer.types.includes(dragType)
                  )
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  const target = lane.some((record) => record.id === drag.id)
                    ? null
                    : status;
                  event.dataTransfer.dropEffect = target ? "move" : "none";
                  if (drag.over !== target) setDrag({ ...drag, over: target });
                }}
                onDragLeave={(event) => {
                  if (
                    over &&
                    !event.currentTarget.contains(
                      event.relatedTarget instanceof Node
                        ? event.relatedTarget
                        : null,
                    )
                  ) {
                    setDrag((current) =>
                      current?.over === status
                        ? { ...current, over: null }
                        : current,
                    );
                  }
                }}
                onDrop={(event) => {
                  if (!event.dataTransfer.types.includes(dragType)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const id = event.dataTransfer.getData(dragType);
                  const record = records.find((item) => item.id === id);
                  setDrag(null);
                  if (drag?.id === id && record) setStatus(record, status);
                }}
              >
                <div className={styles.laneHeader}>
                  <span className={styles.statusTag} data-state={status}>
                    {t(statuses[status])}
                  </span>
                  <span>{lane.length}</span>
                </div>
                {cards.map((record) =>
                  over && record.id === drag.id ? (
                    <div
                      key={record.id}
                      aria-hidden="true"
                      className={styles.dropPreview}
                    >
                      {record.title || t("Untitled")}
                    </div>
                  ) : (
                    <Paper
                      key={record.id}
                      className={styles.card}
                      withBorder
                      p="xs"
                      draggable={editable && record.canEdit && !move.isPending}
                      data-dragging={drag?.id === record.id || undefined}
                      onDragStart={(event) => {
                        if (!editable || !record.canEdit || move.isPending) {
                          event.preventDefault();
                          return;
                        }
                        event.stopPropagation();
                        event.dataTransfer.setData(dragType, record.id);
                        event.dataTransfer.effectAllowed = "move";
                        setDrag({ id: record.id, over: null });
                      }}
                      onDragEnd={() => setDrag(null)}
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
                      {editable &&
                        record.canEdit &&
                        statusControl(record, true)}
                    </Paper>
                  ),
                )}
                {addRecord(status)}
              </section>
            );
          })}
          <VisuallyHidden role="status">
            {drag?.over &&
              t("Move to {{status}}", { status: t(statuses[drag.over]) })}
          </VisuallyHidden>
        </div>
      )}
    </Stack>
  );
}
