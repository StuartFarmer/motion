import { useContext, useLayoutEffect, useRef } from "react";
import type { Editor, EditorEvents, Range } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { v7 as uuid7 } from "uuid";
import { buildPageUrl } from "@/features/page/page.utils";
import { useCreateTreePage } from "@/features/page/tree/hooks/use-tree-mutation";
import { EditorSpaceContext } from "../components/recently-updated/editor-space-context";

declare module "@tiptap/core" {
  interface Storage {
    createLinkedPage?: (slashRange?: Range) => Promise<void>;
  }
}

export function selectionPageTitle(
  editor: Editor,
  range: Range = editor.state.selection,
) {
  const { doc, schema } = editor.state;
  const { from, to } = range;
  if (from >= to) return "";
  const link = schema.marks.link;
  if (!link) return "";
  let linkable = true;
  doc.nodesBetween(from, to, (node, _pos, parent) => {
    if (
      node.isInline &&
      ((!node.isText && node.type.name !== "hardBreak") ||
        !parent.type.allowsMarkType(link) ||
        node.marks.some(
          (mark) => mark.type !== link && mark.type.excludes(link),
        ))
    ) {
      linkable = false;
    }
    return linkable;
  });
  return linkable ? doc.textBetween(from, to, " ", " ").trim() : "";
}

export function useCreateLinkedPage(
  editor: Editor | null,
  pageId: string,
  creatorId: string,
) {
  const spaceId = useContext(EditorSpaceContext);
  const createPage = useCreateTreePage(spaceId);
  const { spaceSlug } = useParams();
  const { t } = useTranslation();
  const pending = useRef(false);

  useLayoutEffect(() => {
    if (!editor || !spaceId || !pageId) return;
    editor.storage.createLinkedPage = async (slashRange) => {
      if (pending.current || editor.isDestroyed || !editor.isEditable) return;
      const title = slashRange ? undefined : selectionPageTitle(editor);
      if (
        !slashRange &&
        (!(editor.state.selection instanceof TextSelection) || !title)
      )
        return;
      const range = slashRange ?? editor.state.selection;
      const source = editor.state.doc.slice(range.from, range.to);
      let start = editor.utils.createMappablePosition(range.from);
      let end = editor.utils.createMappablePosition(range.to);
      const trackRange = ({
        transaction,
        appendedTransactions,
      }: EditorEvents["transaction"]) => {
        for (const tr of [transaction, ...appendedTransactions]) {
          if (!tr.docChanged) continue;
          start = editor.utils.getUpdatedPosition(start, tr).position;
          end = editor.utils.getUpdatedPosition(end, tr).position;
        }
      };
      pending.current = true;
      editor.on("transaction", trackRange);
      try {
        const page = await createPage(pageId, { title }).catch(() => null);
        if (!page || editor.isDestroyed) return;
        const from = start.position;
        const to = end.position;
        const { doc, tr, schema, selection } = editor.state;
        if (
          !editor.isEditable ||
          from >= to ||
          to > doc.content.size ||
          !doc.slice(from, to).eq(source) ||
          (slashRange
            ? !doc
                .resolve(from)
                .parent.type.contentMatch.matchType(schema.nodes.mention)
            : !selectionPageTitle(editor, { from, to }))
        ) {
          notifications.show({
            message: t("Child page created. Open it from the sidebar."),
          });
          return;
        }
        if (slashRange) {
          tr.replaceWith(
            from,
            to,
            schema.nodes.mention.create({
              id: uuid7(),
              entityType: "page",
              entityId: page.id,
              slugId: page.slugId,
              creatorId,
              label: page.title || t("Untitled"),
            }),
          );
        } else {
          tr.addMark(
            from,
            to,
            schema.marks.link.create({
              href: buildPageUrl(spaceSlug, page.slugId, page.title),
              internal: true,
            }),
          );
          tr.setMeta("preventAutolink", true);
          if (selection.from === from && selection.to === to) {
            tr.setSelection(TextSelection.create(tr.doc, to));
          }
        }
        editor.view.dispatch(tr);
      } finally {
        editor.off("transaction", trackRange);
        pending.current = false;
      }
    };
    return () => {
      delete editor.storage.createLinkedPage;
    };
  }, [editor, spaceId, pageId, creatorId, createPage, spaceSlug, t]);
}
