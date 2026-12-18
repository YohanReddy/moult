import { describe, expect, it } from "vitest";
import { can, type Action } from "./permissions";
import { ROLES, type Role } from "./roles";
import { nextStatus, TRANSITIONS, UPDATE_STATUSES, type Transition, type UpdateStatus } from "./workflow";

// Written out by hand on purpose: this is the spec, not a copy of the implementation.
// "-" means the transition is not allowed from that status.
const expected: Record<Transition, Record<UpdateStatus, UpdateStatus | "-">> = {
  submit: { draft: "in_review", in_review: "-", scheduled: "-", published: "-", archived: "-" },
  withdraw: { draft: "-", in_review: "draft", scheduled: "-", published: "-", archived: "-" },
  request_changes: { draft: "-", in_review: "draft", scheduled: "-", published: "-", archived: "-" },
  publish: { draft: "published", in_review: "published", scheduled: "published", published: "-", archived: "-" },
  publish_changes: { draft: "-", in_review: "-", scheduled: "-", published: "published", archived: "-" },
  schedule: { draft: "scheduled", in_review: "scheduled", scheduled: "scheduled", published: "-", archived: "-" },
  unschedule: { draft: "-", in_review: "-", scheduled: "draft", published: "-", archived: "-" },
  unpublish: { draft: "-", in_review: "-", scheduled: "-", published: "draft", archived: "-" },
  archive: { draft: "archived", in_review: "-", scheduled: "-", published: "archived", archived: "-" },
  restore: { draft: "-", in_review: "-", scheduled: "-", published: "-", archived: "draft" },
};

describe("status transitions", () => {
  it("covers every transition", () => {
    expect(Object.keys(expected).sort()).toEqual(Object.keys(TRANSITIONS).sort());
  });

  for (const [transition, row] of Object.entries(expected) as [Transition, Record<UpdateStatus, UpdateStatus | "-">][]) {
    for (const from of UPDATE_STATUSES) {
      it(`${transition} from ${from} → ${row[from]}`, () => {
        expect(nextStatus(from, transition) ?? "-").toBe(row[from]);
      });
    }
  }
});

// Columns: viewer, editor, admin, owner. "y" allowed, "n" refused.
type Row = [Action, string, string];
const matrix: Row[] = [
  // action                      review off   review on
  ["update.read",                "yyyy",      "yyyy"],
  ["update.create",              "nyyy",      "nyyy"],
  ["update.edit",                "nyyy",      "nyyy"],
  ["update.duplicate",           "nyyy",      "nyyy"],
  ["update.submit",              "nyyy",      "nyyy"],
  ["update.withdraw",            "nyyy",      "nyyy"],
  ["update.request_changes",     "nnyy",      "nnyy"],
  ["update.publish",             "nyyy",      "nnyy"],
  ["update.publish_changes",     "nyyy",      "nnyy"],
  ["update.schedule",            "nyyy",      "nnyy"],
  ["update.unschedule",          "nyyy",      "nnyy"],
  ["update.unpublish",           "nyyy",      "nnyy"],
  ["update.archive",             "nyyy",      "nyyy"],
  ["update.restore",             "nyyy",      "nyyy"],
  ["update.trash",               "nyyy",      "nyyy"],
  ["update.untrash",             "nyyy",      "nyyy"],
  ["tags.manage",                "nyyy",      "nyyy"],
  ["collections.manage",         "nyyy",      "nyyy"],
  ["products.manage",            "nnyy",      "nnyy"],
  ["categories.manage",          "nnyy",      "nnyy"],
  ["settings.manage",            "nnyy",      "nnyy"],
  ["members.manage",             "nnyy",      "nnyy"],
  ["audit.read",                 "nnyy",      "nnyy"],
];

// Archiving or trashing something live changes the public site.
const liveMatrix: Row[] = [
  ["update.archive",             "nyyy",      "nnyy"],
  ["update.trash",               "nyyy",      "nnyy"],
  ["update.edit",                "nyyy",      "nyyy"],
];

function check(rows: Row[], live: boolean) {
  for (const [action, off, on] of rows) {
    for (const [requireReview, cells] of [[false, off], [true, on]] as const) {
      ROLES.forEach((role: Role) => {
        const want = cells[["viewer", "editor", "admin", "owner"].indexOf(role)] === "y";
        it(`${role} ${want ? "may" : "may not"} ${action} (review ${requireReview ? "on" : "off"}${live ? ", live" : ""})`, () => {
          expect(can(role, action, { requireReview, live })).toBe(want);
        });
      });
    }
  }
}

describe("role matrix", () => check(matrix, false));
describe("role matrix for live updates", () => check(liveMatrix, true));
