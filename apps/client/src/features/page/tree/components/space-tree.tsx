import { useAtom, useStore } from "jotai";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Group, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  fetchAllAncestorChildren,
  useGetRootSidebarPagesQuery,
  usePageQuery,
} from "@/features/page/queries/page-query.ts";
import classes from "@/features/space/components/sidebar/space-sidebar.module.css";
import { treeDataAtom } from "@/features/page/tree/atoms/tree-data-atom.ts";
import { openTreeNodesAtom } from "@/features/page/tree/atoms/open-tree-nodes-atom.ts";
import { useTreeMutation } from "@/features/page/tree/hooks/use-tree-mutation.ts";
import {
  buildTree,
  findPageInTree,
  mergeRootTrees,
  spaceRoots,
  updateSpaceRoots,
} from "@/features/page/tree/utils/utils.ts";
import { SpaceTreeNode } from "@/features/page/tree/types.ts";
import { getPageTitle } from "@/features/page/page.utils";
import { treeModel } from "@/features/page/tree/model/tree-model";
import { getPageBreadcrumbs } from "@/features/page/services/page-service.ts";
import { extractPageSlugId } from "@/lib";
import { DocTree, type RenderRowProps } from "./doc-tree";
import { SpaceTreeRow } from "./space-tree-row";
import { TableViewRow, useTableViewRows } from "./table-view-rows";

interface SpaceTreeProps {
  spaceId: string;
  readOnly: boolean;
  pageActions?: ReactNode;
  tableActions?: ReactNode;
}

export default function SpaceTree({
  spaceId,
  readOnly,
  pageActions,
  tableActions,
}: SpaceTreeProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const { pageSlug } = useParams();
  const store = useStore();
  const [data, setData] = useAtom(treeDataAtom);
  const { handleMove } = useTreeMutation(spaceId);
  const {
    data: pagesData,
    hasNextPage,
    fetchNextPage,
    isFetching,
  } = useGetRootSidebarPagesQuery({ spaceId });
  const [openTreeNodes, setOpenTreeNodes] = useAtom(openTreeNodesAtom);
  const [pressedId, setPressedId] = useState<string>();
  const [pendingPage, setPendingPage] = useState<{
    id: string;
    pathname: string;
  }>();
  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const pageId = extractPageSlugId(pageSlug);
  const { data: currentPage } = usePageQuery({ pageId });

  useEffect(() => {
    if (!pressedId) return;
    const events = new AbortController();
    const options = { capture: true, signal: events.signal };
    const clear = () => setPressedId(undefined);
    const release = (event: PointerEvent) => {
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-row-id], button, [data-page-action]")
          : null;
      if (
        target?.dataset.rowId !== pressedId ||
        event.metaKey || event.ctrlKey || event.altKey || event.shiftKey
      ) clear();
    };
    window.addEventListener("pointerup", release, options);
    window.addEventListener("pointercancel", clear, options);
    window.addEventListener("dragstart", clear, options);
    window.addEventListener("click", clear, { signal: events.signal });
    window.addEventListener("blur", clear, { signal: events.signal });
    return () => events.abort();
  }, [pressedId]);

  const handlePageClick = useCallback((id: string, pathname: string) => {
    setPendingPage({ id, pathname });
    setPressedId(undefined);
  }, []);

  useLayoutEffect(() => {
    if (!pendingPage) return;
    // The browser URL changes on click. Keep the highlight until the router
    // catches up, or history moves away (Back can cancel an uncommitted route).
    const reconcile = () => {
      if (
        location.pathname === pendingPage.pathname ||
        window.location.pathname !== pendingPage.pathname
      ) setPendingPage(undefined);
    };
    reconcile();
    window.addEventListener("popstate", reconcile);
    return () => window.removeEventListener("popstate", reconcile);
  }, [location, pendingPage]);

  useEffect(() => {
    setIsDataLoaded(false);
  }, [spaceId]);

  useEffect(() => {
    if (hasNextPage && !isFetching) {
      fetchNextPage();
    }
  }, [hasNextPage, fetchNextPage, isFetching, spaceId]);

  useEffect(() => {
    if (!pagesData?.pages || hasNextPage) return;

    const allItems = pagesData.pages.flatMap((page) => page.items);
    const treeData = buildTree(allItems);

    // Keep nodes belonging to other spaces — filteredData filters by spaceId
    // for rendering, so accumulating is safe. Preserves lazy-loaded children
    // and open-state when the user returns to a previously-visited space.
    setData((prev) =>
      updateSpaceRoots(prev, spaceId, (roots) =>
        roots.length > 0 ? mergeRootTrees(roots, treeData) : treeData,
      ),
    );
    setIsDataLoaded(true);
  }, [pagesData, hasNextPage, spaceId]);

  const loadExpanded = useCallback(
    async function loadNodes(nodes: SpaceTreeNode[], signal?: AbortSignal) {
      await Promise.all(
        nodes.map(async (node) => {
          if (
            signal?.aborted ||
            !node.hasChildren ||
            !store.get(openTreeNodesAtom)[node.id]
          )
            return;
          let children = node.children;
          if (!children?.length) {
            children = await fetchAllAncestorChildren({
              pageId: node.id,
              spaceId: node.spaceId,
            });
            if (signal?.aborted) return;
            setData((tree) =>
              treeModel.appendChildren(tree, node.id, children),
            );
          }
          await loadNodes(children, signal);
        }),
      );
    },
    [store, setData],
  );

  useEffect(() => {
    if (!isDataLoaded) return;
    const controller = new AbortController();
    loadExpanded(
      spaceRoots(store.get(treeDataAtom), spaceId),
      controller.signal,
    ).catch((error) => {
      if (!controller.signal.aborted)
        notifications.show({
          color: "red",
          message: getApiErrorMessage(error, t("Something went wrong")),
        });
    });
    return () => controller.abort();
  }, [store, loadExpanded, isDataLoaded, spaceId]);

  useEffect(() => {
    if (!isDataLoaded || !currentPage?.id || currentPage.spaceId !== spaceId)
      return;
    let cancelled = false;

    function expandAncestors(ancestors: { id: string }[]) {
      if (!ancestors.length) return;
      setOpenTreeNodes((prev) => ({
        ...prev,
        ...Object.fromEntries(ancestors.map(({ id }) => [id, true])),
      }));
    }

    async function revealPage() {
      const path = treeModel.path(data, currentPage.id);
      if (path) {
        expandAncestors(path.slice(0, -1));
        return;
      }

      const pathPages = await getPageBreadcrumbs(currentPage.id);
      if (cancelled) return;
      const ancestors = pathPages.filter((node) => node.id !== currentPage.id);
      const children = await Promise.all(
        ancestors.map(({ id }) =>
          fetchAllAncestorChildren({ pageId: id, spaceId }),
        ),
      );
      if (cancelled) return;
      setData((roots) =>
        ancestors.reduce(
          (tree, { id }, i) => treeModel.appendChildren(tree, id, children[i]),
          roots,
        ),
      );
      expandAncestors(ancestors);
    }

    revealPage().catch((error) => {
      if (!cancelled) {
        notifications.show({
          color: "red",
          message: getApiErrorMessage(error, t("Something went wrong")),
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    isDataLoaded,
    spaceId,
    currentPage?.id,
    currentPage?.spaceId,
    location.key,
  ]);

  const handleToggle = useCallback(
    async (id: string, isOpen: boolean) => {
      setOpenTreeNodes((prev) => ({ ...prev, [id]: isOpen }));
      if (isOpen) {
        const node = treeModel.find(data, id) as SpaceTreeNode | null;
        if (node) await loadExpanded([node]);
      }
    },
    [data, setOpenTreeNodes, loadExpanded],
  );

  const filteredData = useMemo(
    () => spaceRoots(data, spaceId),
    [data, spaceId],
  );
  const table = useTableViewRows(filteredData, currentPage, spaceId);
  useEffect(() => {
    if (table.linkedView && table.parentId) {
      setOpenTreeNodes((prev) =>
        prev[table.parentId] ? prev : { ...prev, [table.parentId]: true },
      );
    }
  }, [
    table.linkedView,
    table.parentId,
    table.selectedId,
    location.key,
    setOpenTreeNodes,
  ]);
  const sections = useMemo(
    () => ({
      pages: table.roots.filter((root) => !root.isFullPageTable),
      tables: table.roots.filter((root) => root.isFullPageTable),
    }),
    [table.roots],
  );
  const dragContext = useMemo(() => Symbol(spaceId), [spaceId]);
  const openIds = useMemo(() => {
    const ids = new Set(Object.keys(openTreeNodes).filter((k) => openTreeNodes[k]));
    if (table.parentId && openTreeNodes[table.parentId] === undefined) ids.add(table.parentId);
    return ids;
  }, [openTreeNodes, table.parentId]);
  const selectedId = useMemo(
    () => currentPage?.id ?? findPageInTree(filteredData, pageId)?.id,
    [currentPage?.id, filteredData, pageId],
  );

  // Stable callbacks for DocTree. Without these, every parent render recreates
  // the props and tears down every row's draggable/dropTarget subscription,
  // defeating memo(DocTreeRow).
  const renderRow = useCallback(
    (rowProps: RenderRowProps<SpaceTreeNode>) => rowProps.node.tableView ? <TableViewRow {...rowProps} /> : (
      <SpaceTreeRow
        {...rowProps}
        readOnly={readOnly}
        onPagePress={setPressedId}
        onPageClick={handlePageClick}
      />
    ),
    [readOnly, handlePageClick],
  );
  const disableDragDrop = useCallback(
    (n: SpaceTreeNode) => n.canEdit === false,
    [],
  );
  const getDragLabel = useCallback(
    (n: SpaceTreeNode) => getPageTitle(n.name, n.isBase, t),
    [t],
  );

  return (
    <div className={classes.treeSections}>
      {(
        [
          {
            key: "pages",
            label: t("Pages"),
            empty: t("No pages yet"),
            actions: pageActions,
          },
          {
            key: "tables",
            label: t("Tables"),
            empty: t("No tables yet"),
            actions: tableActions,
          },
        ] as const
      ).map(({ key, label, empty, actions }) => (
        <section key={key} aria-label={label} className={classes.treeSection}>
          <Group className={classes.pagesHeader} justify="space-between">
            <Text size="xs" fw={500} c="dimmed">
              {label}
            </Text>
            <Group gap="xs">{actions}</Group>
          </Group>
          <div className={classes.pages}>
            {isDataLoaded && sections[key].length === 0 && (
              <Text size="xs" c="dimmed" py="xs" px="sm">
                {empty}
              </Text>
            )}
            {isDataLoaded && sections[key].length > 0 && (
              <DocTree<SpaceTreeNode>
                data={sections[key]}
                openIds={openIds}
                selectedId={
                  table.selectedId && openIds.has(table.parentId)
                    ? table.selectedId
                    : selectedId
                }
                pendingSelectionId={pressedId ?? pendingPage?.id}
                renderRow={renderRow}
                onMove={handleMove}
                onToggle={handleToggle}
                readOnly={readOnly}
                disableDrag={disableDragDrop}
                disableDrop={disableDragDrop}
                getDragLabel={getDragLabel}
                uniqueContextId={dragContext}
                aria-label={label}
              />
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
