import { MantineProvider } from "@mantine/core";
import { Editor } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import {
  Subpages,
  dateInputValue,
  pageTitleProperty,
  type DatabaseFilter,
  type DatabaseViewSettings,
  type PropertyValue,
  type RecordProperty,
} from "@docmost/editor-ext";
import type { IPage } from "@/features/page/types/page.types";
import { DatabaseViewTools, useDatabaseView } from "./database-view-tools";
import { databaseViewRows, operatorsFor } from "./database-view";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= (media) => ({
    media,
    matches: false,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  });
});
afterEach(cleanup);

const columns: RecordProperty[] = [
  pageTitleProperty("title"),
  { id: "n", name: "Cost", kind: "number", options: [], revision: 1 },
  {
    id: "tags",
    name: "Tags",
    kind: "multi-select",
    options: ["a", "b"],
    settings: { optionMeta: [{ key: "a", label: "Alpha" }] },
    revision: 1,
  },
  { id: "done", name: "Done", kind: "checkbox", options: [], revision: 1 },
  { id: "when", name: "When", kind: "date", options: [], revision: 1 },
  { id: "owner", name: "Owner", kind: "person", options: [], revision: 1 },
  { id: "link", name: "Client", kind: "relation", options: [], revision: 1 },
  {
    id: "stage",
    name: "Stage",
    kind: "status",
    options: ["done"],
    settings: { optionMeta: [{ key: "done", color: "green" }] },
    revision: 1,
  },
];
const records = ["Second", "First", "Last"].map(
  (title, index) => ({ id: String(index), title }) as IPage,
);
const date = "2024-06-11T03:00:00.000Z";
const values: Record<string, PropertyValue[]> = {
  n: [2, 10, null],
  tags: [["a", "b"], ["b", "a"], []],
  done: [false, true, null],
  when: ["2024-06-09", date, null],
  owner: [["member"], [], []],
  link: [["target-id"], [], []],
  stage: ["done", null, null],
};
const data = {
  records,
  columns,
  people: { member: "Alex" },
  linkedRecords: {
    "target-id": {
      id: "target-id",
      title: "Northwind",
      slugId: "n",
      spaceSlug: "s",
    },
  },
  cellValue: (r: IPage, p: RecordProperty) =>
    values[p.id]?.[Number(r.id)] ?? null,
};
const t = (key: string) => key;

it.each<[string, DatabaseFilter, number[]]>([
  ["number", { field: "n", operator: "greater", value: "2" }, [1]],
  [
    "option membership",
    { field: "tags", operator: "equals", value: "a" },
    [0, 1],
  ],
  ["empty checkbox", { field: "done", operator: "empty", value: "" }, [2]],
  ["unchecked", { field: "done", operator: "equals", value: "false" }, [0]],
  [
    "calendar day",
    {
      field: "when",
      operator: "equals",
      value: dateInputValue(date).slice(0, 10),
    },
    [1],
  ],
  [
    "before day",
    { field: "when", operator: "before", value: "2024-06-10" },
    [0],
  ],
  ["empty relation", { field: "link", operator: "empty", value: "" }, [1, 2]],
  [
    "deleted field",
    { field: "removed", operator: "empty", value: "" },
    [0, 1, 2],
  ],
  [
    "field type changed",
    { field: "done", operator: "greater", value: "0" },
    [0, 1, 2],
  ],
])("applies a %s filter", (_name, filter, indices) => {
  expect(databaseViewRows(data, { filter }, "", t).records).toEqual(
    indices.map((i) => records[i]),
  );
});

it("searches visible display labels and groups equivalent multi-value cells in sort order", () => {
  for (const search of ["alex", "ALPHA", "northwind"])
    expect(databaseViewRows(data, {}, search, t).records).toContain(records[0]);
  expect(databaseViewRows(data, {}, "target-id", t).records).toEqual([]);
  expect(operatorsFor(columns[6])).toEqual(["empty", "filled"]);
  const hidden = { hiddenFields: ["owner", "title"] };
  expect(databaseViewRows(data, hidden, "alex", t).records).toEqual([]);
  expect(databaseViewRows(data, hidden, "first", t).records).toEqual([
    records[1],
  ]);
  const rows = databaseViewRows(
    data,
    { groupBy: "tags", sort: { field: "n", direction: "desc" } },
    "",
    t,
  );
  expect(rows.records).toEqual([records[1], records[0], records[2]]);
  expect(rows.groups.map((g) => [g.label, g.records])).toEqual([
    ["b, Alpha", [records[1], records[0]]],
    ["No value", [records[2]]],
  ]);
  expect(data.records.map((r) => r.title)).toEqual(["Second", "First", "Last"]);
  expect(
    databaseViewRows(data, { sort: { field: "when", direction: "asc" } }, "", t)
      .records,
  ).toEqual(records);
});

it("colors a record using its visible choice field and configured option color", () => {
  const view = databaseViewRows(data, { colorBy: "stage" }, "", t);
  expect(view.colorFields.map((p) => p.id)).toEqual(["stage"]);
  expect(view.colorFor(records[0])).toBe("green");
  expect(view.colorFor(records[1])).toBeUndefined();
  expect(
    databaseViewRows(
      data,
      { colorBy: "stage", hiddenFields: ["stage"] },
      "",
      t,
    ).colorFor(records[0]),
  ).toBeUndefined();
});

it("round-trips both layout preferences and tolerates malformed pasted attributes", () => {
  const editor = new Editor({ extensions: [StarterKit, Subpages] });
  try {
    const viewSettings: DatabaseViewSettings = {
      table: {
        groupBy: "tags",
        colorBy: "stage",
        hiddenFields: ["owner"],
        sort: { field: "n", direction: "asc" },
      },
      board: {
        filter: { field: "done", operator: "equals", value: "false" },
        summary: { field: "n", operation: "average" },
      },
    };
    editor.commands.insertSubpages({ layout: "table", viewSettings });
    editor.commands.setContent(editor.getHTML());
    expect(
      editor.getJSON().content.find((n) => n.type === "subpages").attrs
        .viewSettings,
    ).toEqual(viewSettings);
    editor.commands.setContent(
      '<div data-type="subpages" data-layout="board" data-view-settings="{broken"></div>',
    );
    expect(editor.getJSON().content[0].attrs.viewSettings).toBeNull();
  } finally {
    editor.destroy();
  }
});

function Example({
  editable,
  save,
  viewId = "tasks",
  titleId = "title",
}: {
  editable: boolean;
  save: (v: unknown) => void;
  viewId?: string;
  titleId?: string;
}) {
  const [settings, setSettings] = useState<DatabaseViewSettings>({});
  const view = useDatabaseView({
    ...data,
    columns: [pageTitleProperty(titleId), ...columns.slice(1)],
    layout: "table",
    editable,
    viewId,
    viewSettings: settings,
    onSettingsChange: ({ viewSettings }) => {
      save(viewSettings);
      setSettings(viewSettings);
    },
  });
  return (
    <MantineProvider env="test">
      <DatabaseViewTools {...view.tools} />
      <output>{view.records.map((r) => r.title).join("/")}</output>
    </MantineProvider>
  );
}
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

it("applies and clears a typed filter, changes sort, and persists the field selection", () => {
  const save = vi.fn();
  render(<Example editable save={save} />);
  click("Filter");
  change("Filter field", "n");
  change("Condition", "greater");
  change("Value", "2");
  click("Apply");
  expect(screen.getByRole("status").textContent).toBe("First");
  click("Filter");
  click("Clear filter");
  click("Sort");
  change("Sort by", "n");
  change("Direction", "desc");
  expect(screen.getByRole("status").textContent).toBe("First/Second/Last");
  click("Sort");
  click("Fields");
  const panel = within(screen.getByRole("dialog", { name: "Fields" }));
  expect(
    panel.getByRole<HTMLInputElement>("checkbox", { name: "Name" }).disabled,
  ).toBe(true);
  fireEvent.click(panel.getByLabelText("Tags"));
  expect(save).toHaveBeenLastCalledWith({
    table: { hiddenFields: ["tags"], sort: { field: "n", direction: "desc" } },
  });
  click("Fields");
  click("Color");
  change("Color by", "stage");
  expect(save).toHaveBeenLastCalledWith({
    table: {
      colorBy: "stage",
      hiddenFields: ["tags"],
      sort: { field: "n", direction: "desc" },
    },
  });
});

it("carries primary-field settings over when a copied block gets a new ID", () => {
  const save = vi.fn();
  const ui = render(<Example editable save={save} titleId="original" />);
  click("Sort");
  change("Sort by", "original");
  click("Sort");
  click("Group");
  change("Group by", "original");
  click("Group");
  click("Filter");
  change("Value", "fir");
  click("Apply");
  expect(save).toHaveBeenLastCalledWith({
    table: {
      groupBy: "title",
      sort: { field: "title", direction: "asc" },
      filter: { field: "title", operator: "contains", value: "fir" },
    },
  });
  ui.rerender(<Example editable save={save} titleId="copy" />);
  expect(screen.getByRole("status").textContent).toBe("First");
  click("Sort");
  expect(screen.getByLabelText<HTMLSelectElement>("Sort by").value).toBe(
    "copy",
  );
});

it("lets readers adjust a single view locally and clear search with Escape", () => {
  const save = vi.fn();
  const ui = render(<Example editable={false} save={save} />);
  click("Fields");
  fireEvent.click(screen.getByLabelText("Owner"));
  click("Fields");
  change("Search in view", "Alex");
  expect(screen.getByRole("status").textContent).toBe("");
  ui.rerender(<Example editable={false} save={save} viewId="leads" />);
  expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("");
  change("Search in view", "Alex");
  expect(screen.getByRole("status").textContent).toBe("Second");
  ui.rerender(<Example editable={false} save={save} />);
  expect(screen.getByRole("status").textContent).toBe("");
  fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
  expect(screen.getByRole("status").textContent).toBe("Second/First/Last");
  expect(save).not.toHaveBeenCalled();
});
