import type { PropertyValue, RecordProperty } from "@docmost/editor-ext";

export type LaneValue = string | number | boolean | null;

export function groupValues(value: PropertyValue): LaneValue[] {
  if (Array.isArray(value)) return value.length ? value : [null];
  return [value === "" ? null : value];
}

export function boardLanes(
  property: RecordProperty | undefined,
  values: PropertyValue[],
): LaneValue[] {
  if (!property) return [null];
  if (property.kind === "checkbox") return [true, false, null];
  if (
    property.kind === "select" ||
    property.kind === "multi-select" ||
    property.kind === "status"
  )
    return [...property.options, null];
  const populated = new Set(values.flatMap(groupValues));
  populated.delete(null);
  return [...populated, null];
}

export function movedValue(
  property: RecordProperty,
  previous: PropertyValue,
  source: LaneValue,
  target: LaneValue,
): PropertyValue {
  if (
    (property.kind !== "multi-select" && property.kind !== "person") ||
    target === null
  )
    return target;
  if (property.kind === "person" && property.settings?.personLimit === 1)
    return [String(target)];
  const retained = Array.isArray(previous)
    ? previous.filter((item) => item !== source)
    : [];
  return [...new Set([...retained, String(target)])];
}
