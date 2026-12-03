import { useContext, useLayoutEffect, useRef } from "react";
import {
  Extension,
  getText,
  getTextSerializersFromSchema,
  type Editor,
  type EditorEvents,
  type Range,
} from "@tiptap/core";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { v7 as uuid7 } from "uuid";
import { buildPageUrl } from "@/features/page/page.utils";
import { useCreateTreePage } from "@/features/page/tree/hooks/use-tree-mutation";
import { EditorSpaceContext } from "../components/recently-updated/editor-space-context";
import { moveSelectionShortcut } from "../shortcuts.config";

declare module "@tiptap/core" {
  interface Storage {
    createLinkedPage?: (slashRange?: Range) => Promise<void>;
  }
}

function hasSelectedText(editor: Editor) {
  const { doc, selection } = editor.state;
  return (
    editor.isEditable &&
    (selection instanceof TextSelection || selection instanceof AllSelection) &&
    !selection.empty &&
    !!doc.textBetween(selection.from, selection.to).trim()
  );
}

export function selectedPageContent(editor: Editor) {
  if (!hasSelectedText(editor)) return null;
  const { doc, selection, schema } = editor.state;
  const { from, to, $from } = selection;
  if (
    selection instanceof TextSelection &&
    !$from.parent.type.spec.code &&
    !$from.parent.type.contentMatch.matchType(schema.nodes.mention)
  )
    return null;

  // These nodes and comment threads store part of their content on the source page.
  const content = doc.cut(from, to);
  let pageOwned = false;
  content.descendants((node) => {
    if (
      node.attrs.attachmentId ||
      [
        "footnoteReference",
        "footnotes",
        "subpages",
        "transclusionSource",
      ].includes(node.type.name) ||
      node.marks.some((mark) => mark.type.name === "comment")
    )
      pageOwned = true;
    return !pageOwned;
  });
  if (pageOwned) return null;
  try {
    content.check();
    return content;
  } catch {
    // Cutting a required child out of a structured block can leave an invalid document.
    return null;
  }
}

export const MoveSelectionShortcut = Extension.create({
  name: "moveSelectionShortcut",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      [moveSelectionShortcut]: () => {
        if (
          !this.editor.storage.createLinkedPage ||
          !hasSelectedText(this.editor)
        )
          return false;
        void this.editor.storage.createLinkedPage();
        return true;
      },
    };
  },
});

export function useCreateLinkedPage(
  editor: Editor | null,
  pageId: string,
  creatorId: string,
) {
  const spaceId = useContext(EditorSpaceContext);
  const createPage = useCreateTreePage(spaceId);
  const { spaceSlug } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const pending = useRef(false);

  useLayoutEffect(() => {
    if (!editor || !spaceId || !pageId) return;
    editor.storage.createLinkedPage = async (slashRange) => {
      if (pending.current || editor.isDestroyed || !editor.isEditable) return;
      const content = slashRange ? undefined : selectedPageContent(editor);
      if (!slashRange && !content) {
        if (hasSelectedText(editor)) {
          notifications.show({
            message: t(
              "This selection contains content that must stay on this page.",
            ),
          });
        }
        return;
      }
      const range = slashRange ?? editor.state.selection;
      const source = content ?? editor.state.doc.cut(range.from, range.to);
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
        const firstBlock = content?.firstChild;
        const title =
          firstBlock?.type.name === "heading"
            ? getText(firstBlock, {
                textSerializers: getTextSerializersFromSchema(editor.schema),
              })
                .split("\n", 1)[0]
                .trim()
            : undefined;
        const page = await createPage(pageId, {
          content: content?.toJSON(),
          ...(title && { title }),
        }).catch(() => null);
        if (!page || editor.isDestroyed) return;
        const from = start.position;
        const to = end.position;
        const { doc, tr, schema } = editor.state;
        if (
          !editor.isEditable ||
          from >= to ||
          to > doc.content.size ||
          !doc.cut(from, to).eq(source) ||
          (slashRange &&
            !doc
              .resolve(from)
              .parent.type.contentMatch.matchType(schema.nodes.mention))
        ) {
          notifications.show({
            message: t("Child page created. Open it from the sidebar."),
          });
          return;
        }
        const mention = schema.nodes.mention.create({
          id: uuid7(),
          entityType: "page",
          entityId: page.id,
          slugId: page.slugId,
          creatorId,
          label: page.title || t("Untitled"),
        });
        // Code blocks and a whole-document selection need a block containing the link.
        const replacement = doc
          .resolve(from)
          .parent.type.contentMatch.matchType(mention.type)
          ? mention
          : schema.nodes.paragraph.create(null, mention);
        tr.replaceWith(from, to, replacement);
        editor.view.dispatch(tr);
        if (!slashRange) {
          navigate(buildPageUrl(spaceSlug, page.slugId, page.title), {
            state: { focusPageTitle: page.id },
          });
        }
      } finally {
        editor.off("transaction", trackRange);
        pending.current = false;
      }
    };
    return () => {
      delete editor.storage.createLinkedPage;
    };
  }, [editor, spaceId, pageId, creatorId, createPage, navigate, spaceSlug, t]);
}
