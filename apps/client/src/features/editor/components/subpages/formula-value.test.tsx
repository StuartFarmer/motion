import { MantineProvider } from "@mantine/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FormulaValue } from "./property-scalar";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (value: string) => value }),
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each(["editable", "read-only"])(
  "keeps the malformed %s source visible with a separate error chip",
  async (mode) => {
    const onEdit = vi.fn();
    const editButton =
      mode === "editable"
        ? (content: React.ReactElement) => (
            <button onClick={onEdit}>{content}</button>
          )
        : undefined;
    const view = (value: string) => (
      <MantineProvider>
        <FormulaValue value={value} editButton={editButton} />
      </MantineProvider>
    );
    const value = "\\broken\n  <b>source</b>";
    const { container, rerender } = render(view(value));
    const source = screen.getByText(value, { normalizer: (text) => text });
    expect(source.textContent).toBe(value);
    const chip = screen.getByRole("img", { name: "Invalid equation" });
    expect(chip.closest("[title]")).toBeNull();
    expect(chip.closest("button")).toBeNull();
    expect(chip.tabIndex).toBe(0);
    if (editButton) {
      fireEvent.mouseEnter(chip);
    } else {
      fireEvent.keyDown(document.body, { key: "Tab" });
      act(() => chip.focus());
    }
    const tip = await screen.findByRole("tooltip");
    expect(tip.textContent).toMatch(
      /Undefined control sequence: \\broken at position 1/,
    );
    if (editButton) {
      fireEvent.click(chip);
      expect(onEdit).not.toHaveBeenCalled();
      fireEvent.click(source);
      expect(onEdit).toHaveBeenCalledOnce();
    }
    rerender(view("x^2"));
    expect(source.isConnected).toBe(false);
    expect(container.querySelector(".katex")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Invalid equation" })).toBeNull();
    expect(screen.queryByRole("tooltip")).toBeNull();
  },
);
