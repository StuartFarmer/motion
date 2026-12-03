import { useState } from "react";
import { useStore } from "jotai";
import { treeDataAtom } from "@/features/page/tree/atoms/tree-data-atom";
import { spaceRoots } from "@/features/page/tree/utils";
import { ActionIcon, Tooltip } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { TableDetailsForm } from "@/features/page/components/table-details-form";
import { createFullPageTable } from "@/features/page/full-page-table";

type CreatePage = (
  details?: ReturnType<typeof createFullPageTable>,
) => Promise<void>;

export function SidebarCreateButton({
  kind,
  createPage,
  spaceId,
}: {
  kind: "page" | "table";
  createPage: CreatePage;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const store = useStore();
  const [suggestedName, setSuggestedName] = useState<string | null>(null);
  const label = kind === "table" ? t("Create table") : t("Create page");

  function openTable() {
    const names = new Set(
      spaceRoots(store.get(treeDataAtom), spaceId).map((page) => page.name),
    );
    const prefix = t("Table") + "-";
    let number = 1;
    while (names.has(prefix + number)) number++;
    setSuggestedName(prefix + number);
  }
  return (
    <>
      <Tooltip label={label} withArrow position="right">
        <ActionIcon
          variant="default"
          size={18}
          aria-label={label}
          aria-haspopup={kind === "table" ? "dialog" : undefined}
          onClick={
            kind === "table"
              ? openTable
              : () => void createPage().catch(() => {})
          }
        >
          <IconPlus />
        </ActionIcon>
      </Tooltip>
      {suggestedName && (
        <TableDetailsForm
          mode="create"
          initialName={suggestedName}
          save={(name, description) =>
            createPage(createFullPageTable(name, description))
          }
          close={() => setSuggestedName(null)}
        />
      )}
    </>
  );
}
