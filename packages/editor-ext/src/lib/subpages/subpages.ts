import { v4 as uuid, validate as isUuid } from "uuid";
import { mergeAttributes, Node } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { readDatabaseViewSettings, type DatabaseViewSettings } from "./database-view-settings";
import { readNamedDatabaseViews, type NamedDatabaseView } from "./named-database-views";

export interface SubpagesOptions {
  HTMLAttributes: Record<string, any>;
  view: any;
}

export type SubpagesSortBy = "default" | "title-asc" | "recent";

export interface SubpagesAttributes {
  layout?: "table" | "board";
  groupBy?: string;
  viewSettings?: DatabaseViewSettings | null;
  savedViews?: NamedDatabaseView[] | null;
  databaseId?: string;
  fullPage?: boolean;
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
      fullPage: {
        default: false,
        validate: "boolean",
        parseHTML: (element) => element.getAttribute("data-full-page") === "true",
        renderHTML: ({ fullPage }) => fullPage ? { "data-full-page": "true" } : {},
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
      viewSettings: {
        default: null,
        parseHTML: (element) => {
          const json = element.getAttribute("data-view-settings");
          if (!json) return null;
          try {
            return readDatabaseViewSettings(JSON.parse(json));
          } catch {
            return null;
          }
        },
        renderHTML: ({ viewSettings }) => {
          const views = readDatabaseViewSettings(viewSettings);
          return Object.keys(views).length
            ? { "data-view-settings": JSON.stringify(views) }
            : {};
        },
      },
      savedViews: {
        default: null,
        parseHTML: (element) => {
          const value = element.getAttribute("data-saved-views");
          if (!value) return null;
          try {
            return readNamedDatabaseViews(JSON.parse(value));
          } catch {
            return null;
          }
        },
        renderHTML: ({ savedViews }) => {
          const views = readNamedDatabaseViews(savedViews);
          return views.length ? { "data-saved-views": JSON.stringify(views) } : {};
        },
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
        ({ commands, tr }) => {
          const block = {
            type: this.name,
            attrs: attributes?.layout
              ? { ...attributes, databaseId: attributes.databaseId ?? uuid() }
              : attributes,
          };
          const selection = tr.selection;
          if (selection instanceof NodeSelection && selection.node.type.name === this.name && selection.node.attrs.layout)
            return commands.insertContentAt(selection.to, block);
          return commands.insertContent(block);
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
