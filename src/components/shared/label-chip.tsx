import type { Label } from "@/types/pr";

/** GitHub label colour as a dot; the text keeps theme contrast regardless of label colour. */
export function LabelChip({ label }: { label: Label }) {
  const colour = /^[0-9a-f]{6}$/i.test(label.color) ? `#${label.color}` : "currentColor";
  return (
    <span className="inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[0.7rem] whitespace-nowrap">
      <span className="size-2 rounded-full" style={{ backgroundColor: colour }} aria-hidden />
      {label.name}
    </span>
  );
}
