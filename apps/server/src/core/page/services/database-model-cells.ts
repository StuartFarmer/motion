import type { User } from '@docmost/db/types/entity.types';
import type { KyselyDB } from '@docmost/db/types/kysely.types';
import {
  isChoiceProperty,
  isLookupTarget,
  optionLabel,
  type PropertySettings,
  type PropertyKind,
  type PropertyValue,
  type RecordProperty,
} from '@docmost/editor-ext';
import { sql, type RawBuilder, type SqlBool } from 'kysely';
import {
  modelRecordsQuery,
  modelTablesQuery,
  type ModelRecord,
} from './database-model';

type Cell = { recordId: string; propertyId: string; value: PropertyValue };
type TargetValue = {
  kind: PropertyKind;
  settings: PropertySettings;
  value: PropertyValue;
};
type Target = ModelRecord & { fields: Record<string, TargetValue> };
type Derived = RecordProperty<'lookup' | 'rollup'>;

function derivedValue(
  column: Derived,
  records: Target[],
  blockId: string,
): PropertyValue {
  const fieldId = column.settings?.targetPropertyId;
  if (column.kind === 'lookup') {
    return records.flatMap((record) => {
      if (fieldId === blockId) return [record.title];
      const field = record.fields[fieldId];
      if (!field || !isLookupTarget(field.kind) || field.value === null)
        return [];
      const values = Array.isArray(field.value) ? field.value : [field.value];
      return values.map((value) =>
        isChoiceProperty(field.kind)
          ? optionLabel(String(value), field.settings)
          : String(value),
      );
    });
  }
  const operation = column.settings?.operation;
  if (operation === 'count') return records.length;
  const numbers = records.flatMap((record) => {
    const field = record.fields[fieldId];
    return field?.kind === 'number' && typeof field.value === 'number'
      ? [field.value]
      : [];
  });
  if (!numbers.length) return null;
  if (operation === 'min') return Math.min(...numbers);
  if (operation === 'max') return Math.max(...numbers);
  const sum = numbers.reduce((a, b) => a + b, 0);
  return operation === 'average' ? sum / numbers.length : sum;
}

export async function resolveModelCells(
  db: KyselyDB,
  user: User,
  acl: RawBuilder<SqlBool>,
  columns: RecordProperty[],
  source: {
    recordId: string;
    propertyId: string | null;
    value: PropertyValue;
  }[],
) {
  const relations = columns.filter((p) => p.kind === 'relation');
  const derived = columns.filter(
    (p) => p.kind === 'lookup' || p.kind === 'rollup',
  );
  const relationIds = new Set(relations.map((p) => p.id));
  const derivedIds = new Set(derived.map((p) => p.id));
  const cells: Cell[] = [];
  const links = new Map<string, string[]>();
  const allIds = new Set<string>();
  for (const { recordId, propertyId, value } of source) {
    if (!propertyId || derivedIds.has(propertyId)) continue;
    if (relationIds.has(propertyId)) {
      if (Array.isArray(value)) {
        links.set(recordId + '/' + propertyId, value);
        for (const id of value) allIds.add(id);
      }
    } else cells.push({ recordId, propertyId, value });
  }
  const linkedRecords: Record<string, ModelRecord> = {};
  if (!relations.length && !derived.length)
    return { properties: columns, cells, linkedRecords };

  const pages = [
    ...new Set(relations.map((p) => p.settings?.targetPageId).filter(Boolean)),
  ];
  const blocks = [
    ...new Set(relations.map((p) => p.settings?.targetBlockId).filter(Boolean)),
  ];
  const fields = [
    ...new Set(
      derived.map((p) => p.settings?.targetPropertyId).filter(Boolean),
    ),
  ];
  const tables = new Map<string, Map<string, Target>>();
  if (pages.length) {
    // One snapshot covers target hosts, readable records, current column kinds and their values.
    const { rows } = await sql<Target & { pageId: string; blockId: string }>`
      ${modelTablesQuery(user, acl, pages)}, records AS (
        ${modelRecordsQuery(user, acl, sql`t.block_id = ANY(${blocks}::uuid[]) AND pages.id = ANY(${[...allIds]}::uuid[])`)}
      )
      SELECT t.page_id, t.block_id, r.id, r.title, r.slug_id, r.space_slug,
        (SELECT jsonb_object_agg(c.property_id, jsonb_build_object('value', c.value, 'kind', p.kind, 'settings', p.settings))
          FROM team_database_cells c JOIN team_database_properties p
            ON (p.database_id, p.block_id, p.id) = (c.database_id, c.block_id, c.property_id)
          WHERE (c.database_id, c.block_id, c.record_id) = (r.page_id, r.block_id, r.id)
            AND c.property_id = ANY(${fields}::uuid[])) AS fields
      FROM model_tables t LEFT JOIN records r ON (t.page_id, t.block_id) = (r.page_id, r.block_id)
      WHERE t.block_id = ANY(${blocks}::uuid[])`.execute(db);
    for (const row of rows) {
      const key = row.pageId + '/' + row.blockId;
      if (!tables.has(key)) tables.set(key, new Map());
      if (row.id)
        tables.get(key).set(row.id, { ...row, fields: row.fields ?? {} });
    }
  }

  const unavailable = new Set<string>();
  const recordIds = new Set(source.map((row) => row.recordId));
  for (const relation of relations) {
    const table = tables.get(
      relation.settings?.targetPageId + '/' + relation.settings?.targetBlockId,
    );
    if (!table) unavailable.add(relation.id);
    const dependents = derived.filter(
      (p) => p.settings?.relationPropertyId === relation.id,
    );
    for (const recordId of recordIds) {
      const ids = links.get(recordId + '/' + relation.id) ?? [];
      const visible: Target[] = [];
      for (const id of ids) {
        const record = table?.get(id);
        if (!record) continue;
        visible.push(record);
        linkedRecords[id] = {
          id,
          title: record.title,
          slugId: record.slugId,
          spaceSlug: record.spaceSlug,
        };
      }
      if (visible.length)
        cells.push({
          recordId,
          propertyId: relation.id,
          value: visible.map((r) => r.id),
        });
      for (const column of dependents) {
        const value = derivedValue(
          column,
          visible,
          relation.settings?.targetBlockId,
        );
        if (value !== null && !(Array.isArray(value) && !value.length))
          cells.push({ recordId, propertyId: column.id, value });
      }
    }
  }
  // An inaccessible target's table/field IDs are part of its private schema.
  const properties = columns.map((p) => {
    if (p.kind === 'relation' && unavailable.has(p.id))
      return { ...p, settings: undefined };
    if (
      (p.kind === 'lookup' || p.kind === 'rollup') &&
      (!relationIds.has(p.settings?.relationPropertyId) ||
        unavailable.has(p.settings?.relationPropertyId))
    )
      return { ...p, settings: undefined };
    return p;
  });
  return { properties, cells, linkedRecords };
}
