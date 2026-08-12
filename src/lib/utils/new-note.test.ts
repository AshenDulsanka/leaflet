import { describe, expect, it } from "vitest";

import { buildNewNoteContent } from "$lib/utils/new-note.js";

describe("buildNewNoteContent", () => {
  it("starts a new note below its title and local creation date", () => {
    const createdAt = new Date(2026, 7, 10, 14, 30);

    expect(
      buildNewNoteContent("projects/Leaflet.md", undefined, createdAt),
    ).toBe("# Leaflet\nDate: 2026-08-10\n\n\n");
  });

  it("places template content after the creation metadata", () => {
    const createdAt = new Date(2026, 0, 5, 9, 15);

    expect(
      buildNewNoteContent(
        "reports/findings.md",
        "\n## Scope\nInternal",
        createdAt,
      ),
    ).toBe("# findings\nDate: 2026-01-05\n\n\n## Scope\nInternal");
  });
});
