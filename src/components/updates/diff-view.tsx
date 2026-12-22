import { cn } from "@/lib/cn";
import type { DiffLine } from "@/lib/diff";

/** Lines within this distance of a change stay visible; longer unchanged runs collapse. */
const CONTEXT = 3;

export function DiffView({ lines }: { lines: DiffLine[] }) {
  const changed = lines.map((line) => line.type !== "equal");
  if (!changed.some(Boolean)) return <p className="px-3 py-6 text-center text-sm text-fg-muted">The content is the same.</p>;
  const near = (index: number) => {
    for (let i = Math.max(0, index - CONTEXT); i <= Math.min(lines.length - 1, index + CONTEXT); i += 1) if (changed[i]) return true;
    return false;
  };
  const rows: (DiffLine | { type: "gap"; count: number })[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (near(i)) {
      rows.push(lines[i]);
      continue;
    }
    const last = rows.at(-1);
    if (last && last.type === "gap") last.count += 1;
    else rows.push({ type: "gap", count: 1 });
  }
  return (
    <table className="w-full border-collapse font-mono text-xs">
      <caption className="sr-only">Line changes. Removed lines are marked with a minus, added lines with a plus.</caption>
      <tbody>
        {rows.map((row, index) =>
          row.type === "gap" ? (
            <tr key={index} className="bg-subtle text-fg-subtle">
              <td colSpan={4} className="px-3 py-1">
                {row.count} unchanged {row.count === 1 ? "line" : "lines"}
              </td>
            </tr>
          ) : (
            <tr
              key={index}
              className={cn(
                row.type === "add" && "bg-success-subtle text-success-subtle-fg",
                row.type === "remove" && "bg-danger-subtle text-danger-subtle-fg",
              )}
            >
              <td className="w-10 px-2 text-right align-top text-fg-subtle tabular-nums select-none">{row.oldLine ?? ""}</td>
              <td className="w-10 px-2 text-right align-top text-fg-subtle tabular-nums select-none">{row.newLine ?? ""}</td>
              <td className="w-4 align-top select-none" aria-label={row.type === "add" ? "Added" : row.type === "remove" ? "Removed" : undefined}>
                {row.type === "add" ? "+" : row.type === "remove" ? "−" : ""}
              </td>
              <td className="pr-3 break-all whitespace-pre-wrap">{row.text || " "}</td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}
