import { Paper, Text, VisuallyHidden } from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import { IconArrowsLeftRight, IconPlus } from "@tabler/icons-react";
import { useState, type MouseEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  choiceColor,
  formatDate,
  formatNumber,
  hasOptions,
  optionLabel,
  pageField,
  type ChoiceColor,
  type PropertyValue,
  type RecordProperty,
} from "@docmost/editor-ext";
import type { IPage } from "@/features/page/types/page.types";
import {
  getCoverPosition,
  resolveCover,
} from "@/features/page-cover/page-cover.utils";
import {
  boardLanes,
  groupValues,
  movedValue,
  type LaneValue,
} from "./board-groups";
import type { LinkedRecords } from "./property-model";
import { PropertyContent, PropertyIcon } from "./database-properties";
import {
  isNumericProperty,
  LaneSummary,
  type BoardSummary,
} from "./board-summary";
import styles from "./database.module.css";
import board from "./database-board.module.css";
import choiceStyles from "./property-choice.module.css";

const dragType = "application/x-docmost-record";

type Move = { record: IPage; previous: PropertyValue; source: LaneValue };
type BoardProps = {
  records: IPage[];
  group?: RecordProperty;
  editable: boolean;
  valueOf: (record: IPage) => PropertyValue;
  save: (
    record: IPage,
    value: PropertyValue,
    previous: PropertyValue,
  ) => Promise<void>;
  refresh: () => Promise<unknown>;
  recordLink: (record: IPage) => ReactNode;
  properties: RecordProperty[];
  summary?: BoardSummary;
  colorFor?: (record: IPage) => ChoiceColor | undefined;
  cellValue: (record: IPage, property: RecordProperty) => PropertyValue;
  people?: Record<string, string>;
  linkedRecords?: LinkedRecords;
  openDraft?: (lane: LaneValue, trigger: HTMLButtonElement) => void;
  draftLane?: LaneValue;
  formId: string;
  draftForm: ReactNode;
};

export function RecordCover({
  record,
  className = board.cover,
}: {
  record: IPage;
  className?: string;
}) {
  const cover = resolveCover(record.coverPhoto);
  if (!cover) return null;
  if (cover.kind === "color")
    return (
      <span
        aria-hidden="true"
        className={className}
        style={{ backgroundColor: cover.color }}
      />
    );
  return (
    <img
      key={cover.src}
      className={className}
      src={cover.src}
      style={{
        objectPosition: `50% ${getCoverPosition(record.coverPosition)}%`,
      }}
      alt=""
      draggable={false}
      loading="lazy"
      onError={(event) => {
        event.currentTarget.hidden = true;
      }}
    />
  );
}

export function DatabaseBoard({
  records,
  group,
  editable,
  valueOf,
  save,
  refresh,
  recordLink,
  properties,
  summary,
  colorFor,
  cellValue,
  people = {},
  linkedRecords,
  openDraft,
  draftLane,
  formId,
  draftForm,
}: BoardProps) {
  const { t } = useTranslation();
  const [drag, setDrag] = useState<(Move & { over?: LaneValue }) | null>(null);
  const move = useMutation({
    mutationFn: ({
      record,
      next,
      previous,
    }: {
      record: IPage;
      next: PropertyValue;
      previous: PropertyValue;
    }) => save(record, next, previous),
    onError: refresh,
  });
  const valueFor = (record: IPage) =>
    move.isPending && move.variables.record.id === record.id
      ? move.variables.next
      : valueOf(record);
  const lanes = boardLanes(group, records.map(valueFor));
  const summaryField = properties.find((p) => p.id === summary?.field);
  const cardValue = (record: IPage, p: RecordProperty) =>
    p.id === group?.id ? valueFor(record) : cellValue(record, p);
  const buckets = new Map<LaneValue, IPage[]>();
  for (const record of records) {
    for (const lane of groupValues(valueFor(record))) {
      if (!buckets.has(lane)) buckets.set(lane, []);
      buckets.get(lane).push(record);
    }
  }
  const label = (value: LaneValue) => {
    if (!group) return t("All pages");
    if (value === null) return t("No value");
    if (value === true) return t("Checked");
    if (value === false) return t("Unchecked");
    if (hasOptions(group)) return optionLabel(String(value), group.settings);
    if (
      group.kind === "person" ||
      group.kind === "created-by" ||
      group.kind === "edited-by"
    )
      return people[String(value)] ?? t("Unavailable member");
    if (group.kind === "number")
      return formatNumber(Number(value), group.settings);
    if (
      group.kind === "date" ||
      group.kind === "created-time" ||
      group.kind === "edited-time"
    )
      return formatDate(String(value), group.settings);
    return String(value);
  };
  function canMove(moving: Move, to: LaneValue) {
    return (
      group &&
      !pageField(group.kind) &&
      editable &&
      moving.record.canEdit &&
      !move.isPending &&
      !groupValues(moving.previous).includes(to)
    );
  }
  function moveTo(moving: Move, to: LaneValue) {
    if (!canMove(moving, to)) return;
    const next = movedValue(group, moving.previous, moving.source, to);
    move.mutate({ record: moving.record, next, previous: moving.previous });
  }

  return (
    <>
      {move.isError && (
        <Text role="alert" c="red">
          {t("Could not move card. Check the latest value and try again.")}
        </Text>
      )}
      <div className={`${styles.board} ${board.canvas}`}>
        {lanes.map((lane, index) => {
          const adding = lane === draftLane;
          const color =
            group && lane !== null && hasOptions(group)
              ? choiceColor(String(lane), group.options, group.settings)
              : undefined;
          const addButtonProps = {
            "aria-expanded": adding,
            "aria-controls": adding ? formId : undefined,
            onClick: (event: MouseEvent<HTMLButtonElement>) =>
              openDraft(lane, event.currentTarget),
          };
          const over = drag != null && drag.over === lane;
          const rows = buckets.get(lane) ?? [];
          const cards = over
            ? records.filter(
                (record) =>
                  record.id === drag.record.id ||
                  groupValues(valueFor(record)).includes(lane),
              )
            : rows;
          return (
            <section
              key={JSON.stringify(lane)}
              aria-label={label(lane)}
              data-color={color ?? (lane === null ? undefined : index % 5)}
              data-over={over || undefined}
              onDragOver={(event) => {
                if (!drag || !event.dataTransfer.types.includes(dragType))
                  return;
                event.preventDefault();
                event.stopPropagation();
                const target = canMove(drag, lane) ? lane : undefined;
                event.dataTransfer.dropEffect =
                  target === undefined ? "none" : "move";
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
                )
                  setDrag((current) =>
                    current?.over === lane
                      ? { ...current, over: undefined }
                      : current,
                  );
              }}
              onDrop={(event) => {
                if (!drag || !event.dataTransfer.types.includes(dragType))
                  return;
                event.preventDefault();
                event.stopPropagation();
                if (event.dataTransfer.getData(dragType) === drag.record.id)
                  moveTo(drag, lane);
                setDrag(null);
              }}
            >
              <div className={styles.laneHeader}>
                <span
                  className={`${color ? choiceStyles.tag : styles.statusTag} ${board.laneLabel}`}
                  data-color={color}
                  title={label(lane)}
                >
                  {label(lane)}
                </span>
                <span className={board.count}>
                  {rows.length + (adding ? 1 : 0)}
                </span>
                {openDraft && (
                  <button
                    type="button"
                    className={styles.laneAdd}
                    aria-label={t("Add page to {{lane}}", {
                      lane: label(lane),
                    })}
                    {...addButtonProps}
                  >
                    <IconPlus size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
              {summary && summaryField && isNumericProperty(summaryField) && (
                <LaneSummary
                  field={summaryField}
                  operation={summary.operation}
                  values={rows.map((record) => cardValue(record, summaryField))}
                />
              )}
              {cards.map((record) => {
                if (over && record.id === drag.record.id)
                  return (
                    <div
                      key={record.id}
                      aria-hidden="true"
                      className={styles.dropPreview}
                    >
                      {record.title || t("Untitled")}
                    </div>
                  );
                const movable =
                  !!group &&
                  !pageField(group.kind) &&
                  editable &&
                  record.canEdit;
                const card = {
                  record,
                  previous: valueFor(record),
                  source: lane,
                };
                const cardColor = colorFor?.(record);
                return (
                  <Paper
                    key={record.id}
                    className={
                      cardColor
                        ? `${styles.card} ${choiceStyles.palette} ${board.coloredCard}`
                        : styles.card
                    }
                    data-color={cardColor}
                    withBorder
                    draggable={movable && !move.isPending}
                    data-dragging={
                      (drag?.record.id === record.id && drag.source === lane) ||
                      undefined
                    }
                    onDragStart={(event) => {
                      if (!movable || move.isPending) {
                        event.preventDefault();
                        return;
                      }
                      event.stopPropagation();
                      event.dataTransfer.setData(dragType, record.id);
                      event.dataTransfer.effectAllowed = "move";
                      setDrag(card);
                    }}
                    onDragEnd={() => setDrag(null)}
                  >
                    <RecordCover record={record} />
                    <div className={board.cardBody}>
                      <div className={board.cardTitle}>
                        {recordLink(record)}
                      </div>
                      <dl className={board.fields}>
                        {properties.map((p) => {
                          const value = cardValue(record, p);
                          return (
                            value !== null && (
                              <div key={p.id}>
                                <dt>
                                  <PropertyIcon kind={p.kind} />
                                  {p.name}
                                </dt>
                                <dd>
                                  <PropertyContent
                                    property={p}
                                    value={value}
                                    people={people}
                                    linkedRecords={linkedRecords}
                                  />
                                </dd>
                              </div>
                            )
                          );
                        })}
                      </dl>
                      {movable && (
                        <span
                          className={styles.cardMove}
                          title={t("Move card")}
                        >
                          <IconArrowsLeftRight size={14} aria-hidden="true" />
                          <select
                            aria-label={t("Move {{title}}", {
                              title: record.title || t("Untitled"),
                            })}
                            value={index}
                            disabled={move.isPending}
                            onChange={(event) =>
                              moveTo(
                                card,
                                lanes[Number(event.currentTarget.value)],
                              )
                            }
                          >
                            {lanes.map((to, i) => (
                              <option
                                key={i}
                                value={i}
                                disabled={i !== index && !canMove(card, to)}
                              >
                                {label(to)}
                              </option>
                            ))}
                          </select>
                        </span>
                      )}
                    </div>
                  </Paper>
                );
              })}
              {adding && draftForm}
              {openDraft && (
                <button
                  type="button"
                  className={styles.newPage}
                  {...addButtonProps}
                >
                  <IconPlus size={15} aria-hidden="true" />
                  {t("New page")}
                </button>
              )}
            </section>
          );
        })}
        <VisuallyHidden role="status">
          {drag &&
            drag.over !== undefined &&
            t("Move to {{lane}}", { lane: label(drag.over) })}
        </VisuallyHidden>
      </div>
    </>
  );
}
