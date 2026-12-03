import { TableRow as TiptapTableRow } from "@tiptap/extension-table";

export const TableRow = TiptapTableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      createdAt: { default: null, rendered: false },
      updatedAt: { default: null, rendered: false },
      creatorId: { default: null, rendered: false },
      lastUpdatedById: { default: null, rendered: false },
    };
  },
  content: "(tableCell | tableHeader)*",
});
