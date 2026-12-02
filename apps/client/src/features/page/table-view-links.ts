import type { DatabaseLayout, NamedDatabaseView } from "@docmost/editor-ext";

export function databaseViewSearch(
  search: string,
  blockId: string,
  viewId: string | null,
) {
  const params = new URLSearchParams(search);
  const key = "view." + blockId;
  if (viewId) params.set(key, viewId);
  else params.delete(key);
  return params.toString();
}

export function currentDatabaseView(
  search: string,
  blockId: string,
  layout: DatabaseLayout,
  views: NamedDatabaseView[],
) {
  const id = new URLSearchParams(search).get("view." + blockId);
  return id === "table" ||
    id === "board" ||
    views.some((view) => view.id === id)
    ? id!
    : layout;
}
