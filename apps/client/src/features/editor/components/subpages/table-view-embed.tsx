import { useContext } from "react";
import { Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { readNamedDatabaseViews } from "@docmost/editor-ext";
import { extractPageSlugId } from "@/lib";
import { getFullPageTable } from "@/features/page/full-page-table";
import { usePageQuery } from "@/features/page/queries/page-query";
import {
  databaseViewSearch,
  parseTableEmbedLink,
} from "@/features/page/table-view-links";
import { buildPageUrl } from "@/features/page/page.utils";
import { PagesByLabelContext } from "../pages-by-label/pages-by-label-context";
import { PageDatabase } from "./page-database-block";

export default function TableViewEmbed({ src }: { src: string }) {
  const { t } = useTranslation();
  const host = useContext(PagesByLabelContext);
  const link = parseTableEmbedLink(src);
  const query = usePageQuery(
    { pageId: host && link ? extractPageSlugId(link.pageSlug) : undefined },
    { staleTime: 0 },
  );
  if (
    host &&
    link &&
    (query.isPending || (query.isFetching && !query.isFetchedAfterMount))
  )
    return <Text size="sm">{t("Loading…")}</Text>;

  const page = query.data;
  const attrs = getFullPageTable(page?.content)?.attrs;
  const view = readNamedDatabaseViews(attrs?.savedViews).find(
    (v) => v.id === link?.viewId,
  );
  if (
    !host ||
    !link ||
    query.isError ||
    !page?.space ||
    page.deletedAt ||
    !attrs ||
    (attrs.databaseId ?? page.id) !== link.blockId ||
    (!view && link.viewId !== "table" && link.viewId !== "board")
  ) {
    return (
      <Text c="dimmed" size="sm">
        {t("This table view is unavailable.")}
      </Text>
    );
  }
  const layout = view?.layout ?? (link.viewId === "board" ? "board" : "table");
  const label = view?.name ?? t(layout === "table" ? "Table" : "Board");
  return (
    <PageDatabase
      pageId={page.id}
      spaceId={page.spaceId}
      blockId={link.blockId}
      defaultLayout={layout}
      groupBy={view ? view.groupBy : attrs.groupBy}
      viewSettings={view ? view.viewSettings : attrs.viewSettings}
      editable={false}
      linkedView={{
        id: link.viewId,
        label: (page.title || t("Untitled")) + " / " + label,
        href:
          buildPageUrl(page.space.slug, page.slugId, page.title) +
          "?" +
          databaseViewSearch("", link.blockId, link.viewId),
        spaceSlug: page.space.slug,
      }}
    />
  );
}
