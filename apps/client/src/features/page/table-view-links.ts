import type { DatabaseLayout, NamedDatabaseView } from "@docmost/editor-ext";
import { validate as isUuid } from "uuid";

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

export function tableEmbedLink(path: string, blockId: string, viewId: string) {
  const url = new URL(path, window.location.origin);
  url.search = databaseViewSearch("", blockId, viewId);
  url.searchParams.set("embed", "table-view");
  return url.href;
}

export function parseTableEmbedLink(value: string) {
  if (
    typeof value !== "string" ||
    !value.includes("embed=table-view") ||
    !URL.canParse(value, window.location.origin)
  )
    return null;
  const url = new URL(value, window.location.origin);
  const pageSlug = /^\/s\/[^/]+\/p\/([^/]+)$/.exec(url.pathname)?.[1];
  if (
    url.origin !== window.location.origin ||
    !pageSlug ||
    url.searchParams.get("embed") !== "table-view"
  )
    return null;
  for (const [key, viewId] of url.searchParams) {
    const blockId = key.slice(5);
    if (
      key.startsWith("view.") &&
      isUuid(blockId) &&
      (viewId === "table" || viewId === "board" || isUuid(viewId))
    ) {
      return { pageSlug, blockId, viewId, path: url.pathname + url.search };
    }
  }
  return null;
}
