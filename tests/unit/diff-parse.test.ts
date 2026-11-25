import { describe, expect, it } from "vitest";
import { languageFor, parsePatch } from "@/components/pr-detail/diff-view";

describe("parsePatch", () => {
  const patch = [
    "@@ -10,4 +20,5 @@ function a() {",
    " keep",
    "-old",
    "+new",
    "+extra",
    " tail",
    "\\ No newline at end of file",
    "@@ -40 +50 @@",
    "-x",
    "+y",
  ].join("\n");

  it("numbers lines from each hunk header and skips the no-newline marker", () => {
    expect(parsePatch(patch)).toEqual([
      { kind: "hunk", text: "@@ -10,4 +20,5 @@ function a() {", oldNo: null, newNo: null },
      { kind: "context", text: "keep", oldNo: 10, newNo: 20 },
      { kind: "del", text: "old", oldNo: 11, newNo: null },
      { kind: "add", text: "new", oldNo: null, newNo: 21 },
      { kind: "add", text: "extra", oldNo: null, newNo: 22 },
      { kind: "context", text: "tail", oldNo: 12, newNo: 23 },
      { kind: "hunk", text: "@@ -40 +50 @@", oldNo: null, newNo: null },
      { kind: "del", text: "x", oldNo: 40, newNo: null },
      { kind: "add", text: "y", oldNo: null, newNo: 50 },
    ]);
  });

  it("keeps leading whitespace of the content after the marker", () => {
    expect(parsePatch("@@ -1 +1 @@\n+  indented")[1]).toMatchObject({ kind: "add", text: "  indented", newNo: 1 });
  });
});

describe("languageFor", () => {
  it.each([
    ["src/app/page.tsx", "typescript"],
    ["lib/x.MJS", "javascript"],
    ["pipeline/ingest.py", "python"],
    ["modules/vpc/main.tf", "ini"],
    ["install.sh", "bash"],
    [".github/workflows/ci.yml", "yaml"],
  ])("%s -> %s", (path, lang) => {
    expect(languageFor(path)).toBe(lang);
  });

  it.each(["LICENSE", "image.png", "archive.tar.zzz", ""])("%j -> null", (path) => {
    expect(languageFor(path)).toBeNull();
  });
});
