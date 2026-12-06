import { useMemo, type Ref } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAtomValue } from "jotai";
import { useEditorState } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import { IconTable, IconLayoutKanban } from "@tabler/icons-react";
import { readNamedDatabaseViews } from "@docmost/editor-ext";
import type { SpaceTreeNode } from "../types";
import type { RenderRowProps } from "./doc-tree";
import type { IPage } from "../../types/page.types";
import { pageEditorBindingAtom } from "@/features/editor/atoms/editor-atoms";
import {
  currentDatabaseView,
  databaseViewSearch,
} from "../../table-view-links";
import { getFullPageTable } from "../../full-page-table";
import { mobileSidebarAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import { useToggleSidebar } from "@/components/layouts/global/hooks/hooks/use-toggle-sidebar";
import classes from "../styles/tree.module.css";

export function useTableViewRows(
  roots: SpaceTreeNode[],
  page: IPage | undefined,
  spaceId: string,
) {
  const { t } = useTranslation();
  const binding = useAtomValue(pageEditorBindingAtom);
  const editor = binding?.pageId === page?.id ? binding?.editor : null;
  const live = useEditorState({
    editor: editor ?? null,
    selector: ({ editor }) => {
      if (!editor) return null;
      for (const node of editor.state.doc.content.content)
        if (node.type.name === "subpages" && node.attrs.fullPage)
          return node.attrs;
      return null;
    },
  });
  const { search } = useLocation();
  const attrs = editor ? live : getFullPageTable(page?.content)?.attrs;
  return useMemo(() => {
    if (
      !page ||
      spaceId !== page.spaceId ||
      !attrs ||
      (attrs.layout !== "table" && attrs.layout !== "board")
    )
      return { roots };
    const blockId = attrs.databaseId || page.id;
    const named = readNamedDatabaseViews(attrs.savedViews);
    const views = [
      { id: "table", name: t("Table"), layout: "table" as const },
      { id: "board", name: t("Board"), layout: "board" as const },
      ...named,
    ];
    const active = currentDatabaseView(search, blockId, attrs.layout, named);
    const viewNodes = views.map((v) => ({
      id: page.id + "/" + v.id,
      slugId: page.slugId,
      name: v.name,
      spaceId,
      parentPageId: page.id,
      position: "",
      hasChildren: false,
      children: [],
      canEdit: false,
      tableView: { blockId, id: v.id, layout: v.layout },
    }));
    function insert(nodes: SpaceTreeNode[]): SpaceTreeNode[] {
      let found = false;
      const result = nodes.map((node) => {
        if (node.id === page.id) {
          found = true;
          return {
            ...node,
            hasChildren: true,
            children: [...viewNodes, ...node.children],
          };
        }
        if (node.children.length) {
          const children = insert(node.children);
          if (children !== node.children) {
            found = true;
            return { ...node, children };
          }
        }
        return node;
      });
      return found ? result : nodes;
    }
    return {
      roots: insert(roots),
      parentId: page.id,
      linkedView: new URLSearchParams(search).get("view." + blockId) === active,
      selectedId: page.id + "/" + active,
    };
  }, [roots, page?.id, page?.spaceId, page?.slugId, attrs, search, spaceId, t]);
}

export function TableViewRow({
  node,
  tabIndex,
  treeItemProps,
  rowRef,
}: RenderRowProps<SpaceTreeNode>) {
  const location = useLocation();
  const mobile = useAtomValue(mobileSidebarAtom);
  const toggle = useToggleSidebar(mobileSidebarAtom);
  const { blockId, id, layout } = node.tableView!;
  const Icon = layout === "board" ? IconLayoutKanban : IconTable;
  return (
    <Link
      ref={rowRef as Ref<HTMLAnchorElement>}
      tabIndex={tabIndex}
      {...treeItemProps}
      className={classes.node}
      to={{
        pathname: location.pathname,
        search: databaseViewSearch(location.search, blockId, id),
        hash: location.hash,
      }}
      preventScrollReset
      onClick={() => {
        if (mobile) toggle();
      }}
    >
      <Icon
        className={classes.icon}
        size={16}
        color="var(--mantine-primary-color-light-color)"
        aria-hidden
      />
      <span className={classes.text}>{node.name}</span>
    </Link>
  );
}
