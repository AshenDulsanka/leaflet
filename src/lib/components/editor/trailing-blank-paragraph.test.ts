import { Schema } from "@milkdown/kit/prose/model";
import { EditorState, type Transaction } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { describe, expect, it } from "vitest";

import { ensureTrailingBlankParagraph } from "$lib/components/editor/trailing-blank-paragraph.js";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    heading: { content: "text*", group: "block" },
    paragraph: { content: "text*", group: "block" },
    text: {},
  },
});

describe("ensureTrailingBlankParagraph", () => {
  it("preserves a spacer and writing line after parsed note metadata", () => {
    const doc = schema.node("doc", null, [
      schema.node("heading", null, [schema.text("Leaflet")]),
      schema.node("paragraph", null, [schema.text("Date: 2026-08-10")]),
    ]);
    let state = EditorState.create({ doc });
    const view = {
      get state() {
        return state;
      },
      dispatch(transaction: Transaction) {
        state = state.apply(transaction);
      },
    } as unknown as EditorView;

    expect(
      ensureTrailingBlankParagraph(view, "# Leaflet\nDate: 2026-08-10\n\n\n"),
    ).toBe(true);
    expect(state.doc.childCount).toBe(4);
    expect(state.doc.child(2).type.name).toBe("paragraph");
    expect(state.doc.child(2).content.size).toBe(0);
    expect(state.doc.lastChild?.type.name).toBe("paragraph");
    expect(state.doc.lastChild?.content.size).toBe(0);
    expect(
      ensureTrailingBlankParagraph(view, "# Leaflet\nDate: 2026-08-10\n\n\n"),
    ).toBe(false);
  });
});
