"use client";

import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { common, createLowlight } from "lowlight";
import { Fragment, useMemo } from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import { cn } from "cn";
import type { DiffLineKind } from "@/types/pr-detail";

// Highlighting produces a hast tree rendered as React elements: no HTML strings, no innerHTML.
const lowlight = createLowlight(common);

const EXT_LANG: Record<string, string> = {
  ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  py: "python", rb: "ruby", go: "go", rs: "rust", java: "java", kt: "kotlin", cs: "csharp", php: "php",
  sh: "bash", bash: "bash", zsh: "bash", yml: "yaml", yaml: "yaml", json: "json", md: "markdown", css: "css",
  scss: "scss", html: "xml", xml: "xml", sql: "sql", tf: "ini", toml: "ini", ini: "ini", c: "c", h: "c", cpp: "cpp",
};

/** Lines rendered per file before "show more"; keeps very large diffs from freezing the page. */
export const MAX_RENDERED_LINES = 400;

export function languageFor(path: string): string | null {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const lang = EXT_LANG[ext];
  return lang && lowlight.registered(lang) ? lang : null;
}

interface Line {
  kind: DiffLineKind;
  text: string;
  oldNo: number | null;
  newNo: number | null;
}

export function parsePatch(patch: string): Line[] {
  const lines: Line[] = [];
  let oldNo = 0;
  let newNo = 0;
  for (const raw of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      oldNo = Number(hunk[1]);
      newNo = Number(hunk[2]);
      lines.push({ kind: "hunk", text: raw, oldNo: null, newNo: null });
    } else if (raw.startsWith("+")) lines.push({ kind: "add", text: raw.slice(1), oldNo: null, newNo: newNo++ });
    else if (raw.startsWith("-")) lines.push({ kind: "del", text: raw.slice(1), oldNo: oldNo++, newNo: null });
    else if (raw.startsWith("\\")) continue; // "\ No newline at end of file"
    else lines.push({ kind: "context", text: raw.slice(1), oldNo: oldNo++, newNo: newNo++ });
  }
  return lines;
}

function Code({ text, lang }: { text: string; lang: string | null }) {
  return useMemo(() => {
    if (!lang || !text) return <>{text}</>;
    return toJsxRuntime(lowlight.highlight(lang, text), { Fragment, jsx, jsxs });
  }, [text, lang]);
}

const ROW: Record<DiffLineKind, string> = {
  add: "bg-success/10",
  del: "bg-failure/10",
  context: "",
  hunk: "bg-muted text-muted-foreground",
};
const SIGN: Record<DiffLineKind, string> = { add: "+", del: "-", context: " ", hunk: "" };

export function DiffView({ patch, path, limit }: { patch: string; path: string; limit: number }) {
  const lines = useMemo(() => parsePatch(patch), [patch]);
  const lang = languageFor(path);
  return (
    <table className="w-full border-collapse font-mono text-xs leading-5" aria-label={`Diff of ${path}`}>
      <tbody>
        {lines.slice(0, limit).map((l, i) => (
          <tr key={i} className={ROW[l.kind]}>
            <td className="w-10 select-none px-1 text-right text-muted-foreground tabular-nums">{l.oldNo ?? ""}</td>
            <td className="w-10 select-none px-1 text-right text-muted-foreground tabular-nums">{l.newNo ?? ""}</td>
            <td className={cn("w-4 select-none text-center", l.kind === "add" && "text-success", l.kind === "del" && "text-failure")} aria-hidden>
              {SIGN[l.kind]}
            </td>
            <td className="whitespace-pre-wrap break-all pr-2">
              {l.kind === "hunk" ? l.text : <Code text={l.text} lang={lang} />}
              {l.kind === "add" ? <span className="sr-only"> (added)</span> : l.kind === "del" ? <span className="sr-only"> (removed)</span> : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Lines DiffView renders: "\ No newline at end of file" markers are skipped (see parsePatch). */
export function patchLineCount(patch: string): number {
  return patch.split("\n").filter((l) => !l.startsWith("\\")).length;
}
