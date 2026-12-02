import { validate as isUuid } from 'uuid';
import {
  readDatabaseViewSettings,
  type DatabaseLayout,
  type DatabaseViewSettings,
} from './database-view-settings';

export type NamedDatabaseView = {
  id: string;
  name: string;
  layout: DatabaseLayout;
  groupBy?: string;
  viewSettings?: DatabaseViewSettings;
};

export function readNamedDatabaseViews(raw: unknown): NamedDatabaseView[] {
  if (!Array.isArray(raw)) return [];
  const views: NamedDatabaseView[] = [];
  const ids = new Set<string>();
  for (const view of raw) {
    if (
      !view ||
      !isUuid(view.id) ||
      ids.has(view.id) ||
      typeof view.name !== 'string' ||
      !view.name.trim() ||
      (view.layout !== 'table' && view.layout !== 'board')
    )
      continue;
    ids.add(view.id);
    views.push({
      id: view.id,
      name: view.name.trim().slice(0, 80),
      layout: view.layout,
      ...(typeof view.groupBy === 'string' && { groupBy: view.groupBy }),
      viewSettings: readDatabaseViewSettings(view.viewSettings),
    });
  }
  return views;
}
