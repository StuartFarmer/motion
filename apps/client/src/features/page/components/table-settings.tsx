import { Modal, Text } from "@mantine/core";
import type { Editor } from "@tiptap/core";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { pageEditorBindingAtom } from "@/features/editor/atoms/editor-atoms";
import { getApiErrorMessage } from "@/lib/api-error";
import { usePublishPageTitle } from "../hooks/use-publish-page-title";
import { useUpdateTitlePageMutation } from "../queries/page-query";
import { changeTableDescription, tableDescription } from "../table-description";
import type { IPage } from "../types/page.types";
import { TableDetailsForm } from "./table-details-form";

export function TableSettings({ page }: { page: IPage }) {
  const { t } = useTranslation();
  const binding = useAtomValue(pageEditorBindingAtom);
  const editor = binding?.pageId === page.id ? binding.editor : null;
  const location = useLocation();
  const navigate = useNavigate();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function close() {
    if (!mounted.current) return;
    const params = new URLSearchParams(location.search);
    params.delete("tableSettings");
    navigate(
      { search: params.toString(), hash: location.hash },
      { replace: true, preventScrollReset: true },
    );
  }
  if (!editor) {
    return (
      <Modal opened centered title={t("Table settings")} onClose={close}>
        <Text size="sm" role="status">
          {t("Loading…")}
        </Text>
      </Modal>
    );
  }
  return (
    <EditTableDetails
      page={page}
      editor={editor}
      readOnly={!binding.editable}
      close={close}
    />
  );
}

function EditTableDetails({
  page,
  editor,
  readOnly,
  close,
}: {
  page: IPage;
  editor: Editor;
  readOnly: boolean;
  close: () => void;
}) {
  const { t } = useTranslation();
  const rename = useUpdateTitlePageMutation(page.id);
  const publishTitle = usePublishPageTitle();
  const currentName = page.title ?? "";
  const [originalName] = useState(currentName);
  const [original] = useState(() => tableDescription(editor.state.doc));
  const conflict = t(
    "The table details changed. Reopen settings to see the latest version.",
  );

  async function save(name: string, description: string) {
    const prepareDescription = (errorMessage: string) => {
      if (!original || readOnly || editor.isDestroyed || !editor.isEditable)
        throw new Error(errorMessage);
      const tr = editor.state.tr;
      if (
        description !== original.text &&
        !changeTableDescription(tr, original, description)
      )
        throw new Error(errorMessage);
      return tr;
    };
    let tr = prepareDescription(conflict);
    if (name !== originalName && name !== currentName) {
      if (currentName !== originalName) throw new Error(conflict);
      try {
        publishTitle(
          await rename.mutateAsync({ pageId: page.id, title: name }),
        );
      } catch (error) {
        throw new Error(
          getApiErrorMessage(error, t("Failed to save page title")),
        );
      }
      // A collaborator may edit the document while the title request is in flight.
      if (description === original.text) return;
      tr = prepareDescription(
        t("The name was saved. Reopen settings to review the description."),
      );
    }
    if (tr.docChanged) editor.view.dispatch(tr);
  }

  return (
    <TableDetailsForm
      mode="edit"
      readOnly={readOnly}
      initialName={originalName}
      initialDescription={original?.text ?? ""}
      save={save}
      close={close}
    />
  );
}
