import { test } from "vitest";
import assert from "node:assert/strict";
import { boardLanes, groupValues, movedValue } from "./board-groups.ts";

test("an ungrouped board has one lane and a select shows unused choices", () => {
  assert.deepEqual(boardLanes(undefined, []), [null]);
  assert.deepEqual(
    boardLanes({ kind: "select", options: ["Swiss", "International"] }, []),
    ["Swiss", "International", null],
  );
});

test("dates, numbers, and checkboxes keep their typed values, including false and zero", () => {
  assert.deepEqual(boardLanes({ kind: "number" }, [0, 12, null, 12]), [
    0,
    12,
    null,
  ]);
  assert.deepEqual(boardLanes({ kind: "date" }, ["2026-06-30", null]), [
    "2026-06-30",
    null,
  ]);
  assert.deepEqual(boardLanes({ kind: "checkbox" }, []), [true, false, null]);
  assert.equal(movedValue({ kind: "checkbox" }, true, true, false), false);
});

test("a multi-select move replaces only the source tag; moving to No value clears the cell", () => {
  const tags = { kind: "multi-select" };
  assert.deepEqual(groupValues(["Swiss", "Eligible"]), ["Swiss", "Eligible"]);
  assert.deepEqual(
    movedValue(tags, ["Swiss", "Eligible"], "Swiss", "International"),
    ["Eligible", "International"],
  );
  assert.deepEqual(movedValue(tags, null, null, "Swiss"), ["Swiss"]);
  assert.equal(movedValue(tags, ["Swiss", "Eligible"], "Swiss", null), null);
  assert.deepEqual(groupValues([]), [null]);
});

test("status keeps empty lanes and person moves honor the column limit", () => {
  assert.deepEqual(
    boardLanes({ kind: "status", options: ["Waiting", "Applied"] }, [
      "Applied",
    ]),
    ["Waiting", "Applied", null],
  );
  const person = { kind: "person" };
  assert.deepEqual(movedValue(person, ["alice", "bob"], "bob", "carol"), [
    "alice",
    "carol",
  ]);
  assert.deepEqual(
    movedValue(
      { ...person, settings: { personLimit: 1 } },
      ["bob"],
      "bob",
      "carol",
    ),
    ["carol"],
  );
  assert.equal(movedValue(person, ["bob"], "bob", null), null);
});
