import {
  Button,
  Group,
  Popover,
  NativeSelect,
  Stack,
  Table,
  Text,
  TextInput,
} from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { notifications } from "@mantine/notifications";
import {
  NodeViewWrapper,
  useEditorState,
  type NodeViewProps,
} from "@tiptap/react";
import { useAtomValue } from "jotai";
import { useContext, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { pageEditorBindingAtom } from "@/features/editor/atoms/editor-atoms";
import { buildPageUrl } from "@/features/page/page.utils";
import {
  currentDatabaseView,
  databaseViewSearch,
  tableEmbedLink,
} from "@/features/page/table-view-links";
import { DatabaseViewTabs } from "./database-view-navigation";
import {
  DatabaseViewTools,
  ViewSearch,
  useDatabaseView,
} from "./database-view-tools";
import {
  useCreatePageMutation,
  useUpdatePageMutation,
} from "@/features/page/queries/page-query";
import { getAllSidebarPages } from "@/features/page/services/page-service";
import type { IPage } from "@/features/page/types/page.types";
import { PagesByLabelContext } from "../pages-by-label/pages-by-label-context";
import {
  setDatabaseCell,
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
  IconAdjustmentsHorizontal,
  IconPencil,
  IconCopy,
} from "@tabler/icons-react";

import {
  copyToClipboard,
  legacyStatusPropertyId,
  isModelProperty,
  pageTitleProperty,
  pageField,
  readNamedDatabaseViews,
  type DatabaseViewSettings,
  type NamedDatabaseView,
  type SubpagesAttributes,
  type RecordProperty,
  type PropertyValue,
} from "@docmost/editor-ext";
import { DatabaseBoard, RecordCover } from "./database-board";
import { BoardSummaryControl } from "./board-summary";
import choiceStyles from "./property-choice.module.css";
import { movedValue, type LaneValue } from "./board-groups";
import { NewRecordForm } from "./new-record-form";

type Layout = "table" | "board";
export default function PageDatabaseBlock({
  editor,
  node,
  updateAttributes,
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
          key={host.pageId + "/" + (node.attrs.databaseId ?? "")}
          pageId={host.pageId}
          spaceId={host.spaceId}
          defaultLayout={layout}
          editable={editable}
          fullPage={host.tableWorkspace && node.attrs.fullPage === true}
          blockId={node.attrs.databaseId ?? host.pageId}
          groupBy={node.attrs.groupBy}
          savedViews={node.attrs.savedViews}
          viewSettings={node.attrs.viewSettings}
          onSettingsChange={updateAttributes}
        />
      )}
    </NodeViewWrapper>
  );
}

export function PageDatabase({
  pageId,
  spaceId,
  defaultLayout,
  editable,
  fullPage = false,
  linkedView,
  blockId = pageId,
  groupBy: defaultGroup,
  savedViews,
  viewSettings: defaultSettings,
  onSettingsChange,
}: {
  pageId: string;
  spaceId: string;
  defaultLayout: Layout;
  groupBy?: string;
  savedViews?: NamedDatabaseView[] | null;
  viewSettings?: DatabaseViewSettings | null;
  blockId?: string;
  onSettingsChange?: (changes: Partial<SubpagesAttributes>) => void;
  editable: boolean;
  fullPage?: boolean;
  linkedView?: { id: string; label: string; href: string; spaceSlug: string };
}) {
  const { t } = useTranslation();
  const { spaceSlug } = useParams();
  const client = useQueryClient();
  const views = useMemo(() => readNamedDatabaseViews(savedViews), [savedViews]);
  const location = useLocation();
  const navigate = useNavigate();
  const viewId =
    linkedView?.id ??
    currentDatabaseView(location.search, blockId, defaultLayout, views);
  const activeView = views.find((view) => view.id === viewId);
  const layout: Layout = linkedView
    ? defaultLayout
    : (activeView?.layout ?? (viewId === "board" ? "board" : "table"));
  const [readerGroups, setReaderGroups] = useState<Record<string, string>>({});
  const savedGroupBy = activeView ? activeView.groupBy : defaultGroup;
  const groupBy = (!editable && readerGroups[viewId]) || savedGroupBy;
  const viewSettings = activeView ? activeView.viewSettings : defaultSettings;
  function selectView(id: string) {
    navigate(
      {
        pathname: location.pathname,
        search: databaseViewSearch(location.search, blockId, id),
        hash: location.hash,
      },
      { preventScrollReset: true },
    );
  }
  function changeView(
    changes: Pick<SubpagesAttributes, "layout" | "groupBy" | "viewSettings">,
  ) {
    if (!editable) return;
    if (activeView) {
      onSettingsChange?.({
        savedViews: views.map((view) =>
          view.id === viewId
            ? {
                ...view,
                ...changes,
                viewSettings: changes.viewSettings ?? view.viewSettings,
              }
            : view,
        ),
      });
    } else {
      onSettingsChange?.(changes);
      if (changes.layout) selectView(changes.layout);
    }
  }
  const formId = useId();
  const failedDrafts = useRef<
    { view: string; lane: LaneValue; title: string }[]
  >([]);
  const [draft, setDraft] = useState<{
    initialTitle: string;
    lane: LaneValue;
    view: string;
    trigger: HTMLButtonElement;
  } | null>(null);
  const rename = useUpdatePageMutation();
  const [editingTitle, setEditingTitle] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const queryKey = ["page-database", spaceId, pageId, blockId];
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const [
        result,
        { titleProperty, properties, cells, linkedRecords, people = {} },
      ] = await Promise.all([
        getAllSidebarPages({ pageId, blockId }),
        getDatabaseProperties(pageId, blockId),
      ]);
      const records = result.pages.flatMap((page) => page.items);
      const names = { ...people };
      for (const record of records) {
        for (const actor of [record.creator, record.lastUpdatedBy])
          if (actor) names[actor.id] = actor.name;
      }
      return {
        records,
        people: names,
        linkedRecords,
        properties,
        titleProperty,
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
  const records = query.data?.records ?? [];
  const properties = query.data?.properties ?? [];
  const primary = query.data?.titleProperty ?? pageTitleProperty(blockId);
  const columns = [primary, ...properties];
  const groupable = properties.filter((p) => !isModelProperty(p.kind));
  const group =
    groupBy === "title"
      ? primary
      : groupable.find((p) => p.id === (groupBy ?? legacyStatusPropertyId));
  const groupIsComputed = group && !!pageField(group.kind);
  function cellValue(record: IPage, property: RecordProperty): PropertyValue {
    const source = pageField(property.kind);
    if (source) {
      const value = record[source];
      return value instanceof Date ? value.toISOString() : (value ?? null);
    }
    return query.data?.values[record.id + "/" + property.id] ?? null;
  }
  const view = useDatabaseView({
    layout,
    viewId,
    records,
    columns,
    cellValue,
    people: query.data?.people,
    linkedRecords: query.data?.linkedRecords,
    viewSettings,
    onSettingsChange: changeView,
    editable,
  });
  const visibleProperties = view.columns.filter(
    (property) => property.id !== blockId,
  );

  async function renameRecord(record: IPage, title: string) {
    await rename.mutateAsync({ pageId: record.id, title });
    await refresh();
  }

  function recordLink(record: IPage, showCover = false) {
    return (
      <Link
        draggable={false}
        to={buildPageUrl(
          linkedView?.spaceSlug ?? spaceSlug,
          record.slugId,
          record.title,
        )}
      >
        {showCover && (
          <RecordCover record={record} className={styles.rowCover} />
        )}
        {record.title || t("Untitled")}
      </Link>
    );
  }

  const viewKey =
    layout === "board" && group
      ? JSON.stringify([viewId, layout, group.id, group.revision])
      : viewId;
  const activeDraft = editable && draft?.view === viewKey ? draft : null;
  function openDraft(lane: LaneValue, trigger: HTMLButtonElement) {
    if (activeDraft && activeDraft.lane === lane) {
      trigger.ownerDocument
        .getElementById(formId)
        ?.querySelector("input")
        ?.focus();
      return;
    }
    setEditingTitle(null);
    const failed = failedDrafts.current.findIndex(
      (entry) => entry.view === viewKey && entry.lane === lane,
    );
    const initialTitle =
      failed >= 0 ? failedDrafts.current.splice(failed, 1)[0].title : "";
    setDraft({ lane, view: viewKey, trigger, initialTitle });
  }

  const draftForm = activeDraft && (
    <NewRecordForm
      id={formId}
      trigger={activeDraft.trigger}
      initialTitle={activeDraft.initialTitle}
      finish={async (title) => {
        setDraft((current) => (current === activeDraft ? null : current));
        if (!title) return;
        const initialCell =
          layout === "board" &&
          group &&
          group.id !== blockId &&
          !groupIsComputed
            ? {
                id: group.id,
                revision: group.revision,
                value: movedValue(group, null, null, activeDraft.lane),
              }
            : undefined;
        try {
          await create.mutateAsync({
            spaceId,
            parentPageId: pageId,
            title,
            ...(blockId !== pageId && { teamDatabaseId: blockId }),
            ...(initialCell && { initialCell }),
          });
        } catch {
          // The mutation reports the error. Restore the name when this lane is reopened.
          failedDrafts.current.push({
            view: viewKey,
            lane: activeDraft.lane,
            title,
          });
          return;
        }
        await refresh();
      }}
    />
  );

  if (query.isError) {
    return (
      <Button color="red" variant="subtle" onClick={() => query.refetch()}>
        {t("Could not load records. Retry")}
      </Button>
    );
  }

  return (
    <Stack
      gap={0}
      my={fullPage ? 0 : "md"}
      className={styles.workbench}
      data-database-controls
      data-full-page={fullPage || undefined}
    >
      <div className={styles.toolbar}>
        {linkedView ? (
          <Link to={linkedView.href}>{linkedView.label}</Link>
        ) : (
          <DatabaseViewTabs
            compact={fullPage}
            views={views}
            current={viewId}
            layout={layout}
            groupBy={groupBy}
            viewSettings={viewSettings}
            onSelect={selectView}
            onChange={
              editable && query.isSuccess
                ? (savedViews) => onSettingsChange?.({ savedViews })
                : undefined
            }
          />
        )}
        {(fullPage || linkedView) && query.isSuccess && (
          <ViewSearch
            search={view.tools.search}
            setSearch={view.tools.setSearch}
          />
        )}
        <Group gap="xs">
          {!linkedView && query.isSuccess && (
            <button
              type="button"
              className={styles.tabAction}
              title={t("Copy view to embed")}
              aria-label={t("Copy view to embed")}
              onClick={async () => {
                const copied = await copyToClipboard(
                  tableEmbedLink(location.pathname, blockId, viewId),
                );
                if (copied) {
                  notifications.show({
                    message: t("Paste the copied view into a page."),
                  });
                } else {
                  notifications.show({
                    color: "red",
                    message: t("Could not copy the table view."),
                  });
                }
              }}
            >
              <IconCopy size={16} aria-hidden />
            </button>
          )}
          {editable && query.isSuccess && (
            <Popover
              position="bottom-end"
              width={280}
              shadow="md"
              trapFocus
              returnFocus
            >
              <Popover.Target>
                <button
                  type="button"
                  className={styles.viewTab}
                  aria-label={t("View settings")}
                  title={t("View settings")}
                >
                  <IconAdjustmentsHorizontal size={17} />
                </button>
              </Popover.Target>
              <Popover.Dropdown>
                <Stack gap="sm">
                  <Text fw={600} size="sm">
                    {t("Layout")}
                  </Text>
                  <div className={styles.layoutPicker}>
                    {(["table", "board"] as const).map((view) => (
                      <button
                        type="button"
                        key={view}
                        aria-pressed={layout === view}
                        onClick={() => {
                          changeView({ layout: view });
                        }}
                      >
                        {view === "table" ? (
                          <IconTable size={20} />
                        ) : (
                          <IconLayoutKanban size={20} />
                        )}
                        {t(view === "table" ? "Table" : "Board")}
                      </button>
                    ))}
                  </div>
                  {layout === "board" && (
                    <NativeSelect
                      label={t("Group by")}
                      value={group?.id ?? "none"}
                      data={[
                        { value: "none", label: t("None") },
                        ...[primary, ...groupable].map((p) => ({
                          value: p.id,
                          label: p.name,
                        })),
                      ]}
                      onChange={(event) =>
                        changeView({
                          groupBy:
                            event.currentTarget.value === blockId
                              ? "title"
                              : event.currentTarget.value,
                        })
                      }
                    />
                  )}
                </Stack>
              </Popover.Dropdown>
            </Popover>
          )}
          {editable &&
            query.isSuccess &&
            (layout === "table" ||
              group?.id === blockId ||
              groupIsComputed) && (
              <button
                type="button"
                className={styles.newButton}
                aria-expanded={!!activeDraft}
                aria-controls={activeDraft ? formId : undefined}
                onClick={(event) => openDraft(null, event.currentTarget)}
              >
                <IconPlus size={15} aria-hidden="true" />
                {t("New")}
              </button>
            )}
        </Group>
      </div>
      {query.isSuccess && !linkedView && (
        <div className={styles.dataTools}>
          {layout === "board" && (
            <label className={styles.stackControl}>
              <IconLayoutKanban size={15} aria-hidden />
              {t("Stacked by")}
              <select
                aria-label={t("Stacked by")}
                value={group?.id ?? "none"}
                onChange={(event) => {
                  const next =
                    event.currentTarget.value === blockId
                      ? "title"
                      : event.currentTarget.value;
                  if (editable) changeView({ groupBy: next });
                  else
                    setReaderGroups((current) => ({
                      ...current,
                      [viewId]: next,
                    }));
                }}
              >
                <option value="none">{t("None")}</option>
                {[primary, ...groupable].map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {layout === "board" && (
            <BoardSummaryControl
              properties={visibleProperties}
              summary={view.tools.options.summary}
              onSummaryChange={(summary) => view.tools.change({ summary })}
            />
          )}
          <DatabaseViewTools
            key={viewId}
            {...view.tools}
            showSearch={!fullPage}
          />
        </div>
      )}
      {query.isPending ? (
        <Text>{t("Loading…")}</Text>
      ) : layout === "table" ? (
        <>
          <div className={styles.gridScroll}>
            <Table className={styles.grid} aria-label={t("Records")}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th
                    data-row-number
                    scope="col"
                    aria-label={t("Row number")}
                  >
                    #
                  </Table.Th>
                  {view.columns.map((property) => (
                    <Table.Th scope="col" key={property.id}>
                      {editable ? (
                        <PropertyHeader
                          properties={properties}
                          property={property}
                          pageId={pageId}
                          blockId={blockId}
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
                      <PropertyHeader
                        properties={properties}
                        showAddLabel={!properties.length}
                        pageId={pageId}
                        blockId={blockId}
                        refresh={refresh}
                      />
                    </Table.Th>
                  )}
                </Table.Tr>
              </Table.Thead>
              {view.groups.map((section) => (
                <Table.Tbody key={section.key}>
                  {section.label !== null && (
                    <Table.Tr>
                      <Table.Th
                        scope="rowgroup"
                        colSpan={view.columns.length + (editable ? 2 : 1)}
                        className={styles.groupLabel}
                      >
                        {section.label}
                        <span>{section.records.length}</span>
                      </Table.Th>
                    </Table.Tr>
                  )}
                  {section.records.map((record, index) => (
                    <Table.Tr
                      key={record.id}
                      className={choiceStyles.palette}
                      data-color={view.colorFor(record)}
                    >
                      <Table.Td data-row-number>{index + 1}</Table.Td>
                      <Table.Td data-record-title>
                        {editingTitle === record.id &&
                        editable &&
                        record.canEdit ? (
                          <form
                            onSubmit={async (event) => {
                              event.preventDefault();
                              try {
                                await renameRecord(record, draftTitle.trim());
                                setEditingTitle(null);
                              } catch {
                                /* Keep the draft while the error is visible. */
                              }
                            }}
                          >
                            <Group gap={4} wrap="nowrap">
                              <TextInput
                                size="xs"
                                autoFocus
                                aria-label={primary.name}
                                value={draftTitle}
                                onChange={(event) =>
                                  setDraftTitle(event.currentTarget.value)
                                }
                                onKeyDown={(event) => {
                                  if (event.key === "Escape")
                                    setEditingTitle(null);
                                }}
                              />
                              <Button
                                size="compact-xs"
                                type="submit"
                                disabled={rename.isPending}
                              >
                                {t("Save")}
                              </Button>
                            </Group>
                            {rename.isError && (
                              <Text size="xs" c="red" role="alert">
                                {t("Could not rename page")}
                              </Text>
                            )}
                          </form>
                        ) : (
                          <div className={styles.recordName}>
                            {recordLink(record, true)}
                            {editable && record.canEdit && (
                              <button
                                type="button"
                                aria-label={t("Rename page {{title}}", {
                                  title: record.title,
                                })}
                                onClick={() => {
                                  rename.reset();
                                  setDraftTitle(record.title ?? "");
                                  setEditingTitle(record.id);
                                }}
                              >
                                <IconPencil size={14} />
                              </button>
                            )}
                          </div>
                        )}
                      </Table.Td>
                      {visibleProperties.map((property) => (
                        <Table.Td
                          data-kind={property.kind}
                          key={property.id + "/" + property.revision}
                        >
                          <PropertyCell
                            pageId={pageId}
                            blockId={blockId}
                            title={record.title}
                            property={property}
                            value={cellValue(record, property)}
                            people={query.data?.people}
                            linkedRecords={query.data?.linkedRecords}
                            editable={editable && record.canEdit}
                            onCommit={async (next, previous) => {
                              await setDatabaseCell(
                                pageId,
                                blockId,
                                record.id,
                                property,
                                next,
                                previous,
                              );
                              await refresh();
                            }}
                          />
                        </Table.Td>
                      ))}
                      {editable && <Table.Td />}
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              ))}
              <Table.Tbody>
                {records.length > 0 && !view.records.length && (
                  <Table.Tr>
                    <Table.Td
                      colSpan={view.columns.length + (editable ? 2 : 1)}
                      className={styles.emptyGrid}
                    >
                      {t("No matching records")}
                    </Table.Td>
                  </Table.Tr>
                )}
                {draftForm && (
                  <Table.Tr>
                    <Table.Td data-row-number />
                    <Table.Td>{draftForm}</Table.Td>
                    <Table.Td colSpan={visibleProperties.length + 1} />
                  </Table.Tr>
                )}
                {editable && (
                  <Table.Tr>
                    <Table.Td
                      colSpan={view.columns.length + 2}
                      className={styles.addRecordRow}
                    >
                      <button
                        type="button"
                        onClick={(event) =>
                          openDraft(null, event.currentTarget)
                        }
                        aria-expanded={!!activeDraft}
                        aria-controls={activeDraft ? formId : undefined}
                      >
                        <IconPlus size={15} aria-hidden />
                        {t("New record")}
                      </button>
                    </Table.Td>
                  </Table.Tr>
                )}
              </Table.Tbody>
            </Table>
          </div>
        </>
      ) : (
        <DatabaseBoard
          key={group ? group.id + "/" + group.revision : "none"}
          records={view.records}
          colorFor={view.colorFor}
          summary={view.tools.options.summary}
          group={group}
          editable={editable}
          valueOf={(record) =>
            group?.id === blockId
              ? record.title || null
              : group
                ? cellValue(record, group)
                : null
          }
          save={async (record, value, previous) => {
            if (!group) return;
            if (group.id === blockId)
              await renameRecord(record, String(value ?? ""));
            else {
              await setDatabaseCell(
                pageId,
                blockId,
                record.id,
                group,
                value,
                previous,
              );
              await refresh();
            }
          }}
          refresh={refresh}
          recordLink={recordLink}
          properties={visibleProperties}
          people={query.data?.people}
          linkedRecords={query.data?.linkedRecords}
          cellValue={cellValue}
          openDraft={
            editable && group?.id !== blockId && !groupIsComputed
              ? openDraft
              : undefined
          }
          draftLane={activeDraft?.lane}
          formId={formId}
          draftForm={draftForm}
        />
      )}
      {fullPage && query.isSuccess && (
        <div className={styles.recordCount}>
          {t(
            view.records.length === 1
              ? "{{count}} record"
              : "{{count}} records",
            { count: view.records.length },
          )}
        </div>
      )}
    </Stack>
  );
}
