/** Colors for emails, which cannot rely on CSS variables. Values match tokens.css, light mode. */
export const EMAIL_COLORS = {
  canvas: "#faf9f7",
  surface: "#ffffff",
  subtle: "#f4f3f0",
  fg: "#1c1a18",
  muted: "#57524c",
  faint: "#736d66",
  border: "#ebe9e5",
  accent: "#3a4fc4",
  callout: {
    info: { background: "#eef0fa", color: "#2f3f9e" },
    success: { background: "#e9f3ec", color: "#23633c" },
    warning: { background: "#fbf1e2", color: "#8a4b05" },
    danger: { background: "#fcecea", color: "#a12b22" },
  },
} as const;
