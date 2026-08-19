import { describe, expect, it } from "vitest";

import type { FileNode } from "$lib/types";
import { getSiblingPathsWithTargetLast } from "./tree-utils";

describe("getSiblingPathsWithTargetLast", () => {
  it("moves a newly created nested node to the end of its siblings", () => {
    const tree: FileNode[] = [
      {
        name: "folder",
        path: "workspace/folder",
        type: "folder",
        children: [
          { name: "beta", path: "workspace/folder/beta.md", type: "file" },
          { name: "alpha", path: "workspace/folder/alpha.md", type: "file" },
        ],
      },
    ];

    expect(
      getSiblingPathsWithTargetLast(tree, "workspace/folder/beta.md"),
    ).toEqual([
      "workspace/folder/alpha.md",
      "workspace/folder/beta.md",
    ]);
  });
});
