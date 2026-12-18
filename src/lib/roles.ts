export const ROLES = ["owner", "admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

const rank: Record<Role, number> = { viewer: 1, editor: 2, admin: 3, owner: 4 };

export function atLeast(role: Role, minimum: Role) {
  return rank[role] >= rank[minimum];
}

export const roleLabels: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

export const roleDescriptions: Record<Role, string> = {
  owner: "Full control, including billing and deleting the workspace.",
  admin: "Manage members and settings, and publish.",
  editor: "Write and publish updates.",
  viewer: "Read-only access to the dashboard.",
};

/** Roles an actor may assign to others. Only the owner can hand over ownership, via transfer. */
export function assignableRoles(actor: Role): Role[] {
  if (actor === "owner") return ["admin", "editor", "viewer"];
  if (actor === "admin") return ["admin", "editor", "viewer"];
  return [];
}
