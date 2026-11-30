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
  "explains a malformed %s formula and clears the chip after correction",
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
    const { container, rerender } = render(view("\\broken"));
    const chip = screen.getByRole("img", { name: "Invalid equation" });
    const target = editButton ? screen.getByRole("button") : chip;
    expect(chip.closest("[title]")).toBeNull();
    expect(target.tabIndex).toBe(0);
    if (editButton) {
      expect(chip.hasAttribute("tabindex")).toBe(false);
      fireEvent.mouseEnter(target);
    } else {
      fireEvent.keyDown(document.body, { key: "Tab" });
      act(() => target.focus());
    }
    const tip = await screen.findByRole("tooltip");
    expect(tip.textContent).toMatch(
      /Undefined control sequence: \\broken at position 1/,
    );
    if (editButton) {
      fireEvent.click(target);
      expect(onEdit).toHaveBeenCalledOnce();
    }
    rerender(view("x^2"));
    expect(container.querySelector(".katex")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Invalid equation" })).toBeNull();
    expect(screen.queryByRole("tooltip")).toBeNull();
  },
);
