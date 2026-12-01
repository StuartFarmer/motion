import { v4 as uuid, validate as isUuid } from "uuid";
import { mergeAttributes, Node } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";

export interface SubpagesOptions {
  HTMLAttributes: Record<string, any>;
  view: any;
}

export type SubpagesSortBy = "default" | "title-asc" | "recent";

export interface SubpagesAttributes {
  layout?: "table" | "board";
  groupBy?: string;
  databaseId?: string;
  sortBy?: SubpagesSortBy;
  heading?: string;
  hideHeading?: boolean;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    subpages: {
      insertSubpages: (attributes?: SubpagesAttributes) => ReturnType;
    };
  }
}

export const Subpages = Node.create<SubpagesOptions>({
  name: "subpages",

  addOptions() {
    return {
      HTMLAttributes: {},
      view: null,
    };
  },

  addAttributes() {
    return {
      layout: {
        default: null,
        parseHTML: (element) => {
          const layout = element.getAttribute("data-layout");
          return layout === "table" || layout === "board" ? layout : null;
        },
        renderHTML: ({ layout }) => layout ? { "data-layout": layout } : {},
      },
      databaseId: {
        default: null,
        parseHTML: (element) => {
          const id = element.getAttribute("data-database-id");
          return isUuid(id) ? id : null;
        },
        renderHTML: ({ databaseId }) => databaseId ? { "data-database-id": databaseId } : {},
      },
      groupBy: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-group-by"),
        renderHTML: ({ groupBy }) => groupBy ? { "data-group-by": groupBy } : {},
      },
      sortBy: {
        default: "default",
        parseHTML: (element: HTMLElement) =>
          element.getAttribute("data-sort-by") || "default",
        renderHTML: (attributes: SubpagesAttributes) => ({
          "data-sort-by": attributes.sortBy || "default",
        }),
      },
      heading: {
        default: "",
        validate: "string",
        parseHTML: (element) => element.getAttribute("data-heading") || "",
        renderHTML: ({ heading }) =>
          heading ? { "data-heading": heading } : {},
      },
      hideHeading: {
        default: false,
        validate: "boolean",
        parseHTML: (element) =>
          element.getAttribute("data-hide-heading") === "true",
        renderHTML: ({ hideHeading }) =>
          hideHeading ? { "data-hide-heading": "true" } : {},
      },
    };
  },

  group: "block",
  atom: true,
  draggable: true,
  isolating: true,

  parseHTML() {
    return [
      {
        tag: `div[data-type="${this.name}"]`,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(
        { "data-type": this.name },
        this.options.HTMLAttributes,
        HTMLAttributes
      ),
    ];
  },

  addCommands() {
    return {
      insertSubpages:
        (attributes) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: attributes?.layout
              ? { ...attributes, databaseId: attributes.databaseId ?? uuid() }
              : attributes,
          });
        },
    };
  },

  addNodeView() {
    // Force the react node view to render immediately using flush sync (https://github.com/ueberdosis/tiptap/blob/b4db352f839e1d82f9add6ee7fb45561336286d8/packages/react/src/ReactRenderer.tsx#L183-L191)
    this.editor.isInitialized = true;

    const list = ReactNodeViewRenderer(this.options.view);
    const database = ReactNodeViewRenderer(this.options.view, {
      stopEvent: ({ event }) =>
        event.target instanceof Element &&
        Boolean(event.target.closest("[data-database-controls]")),
    });
    return (props) => props.node.attrs.layout ? database(props) : list(props);
  },
});
