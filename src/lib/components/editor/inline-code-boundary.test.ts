import { Schema } from "@milkdown/kit/prose/model";
import {
  EditorState,
  TextSelection,
  type Transaction,
} from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { describe, expect, it } from "vitest";

import { createInlineCodeBoundaryPlugin } from "$lib/components/editor/inline-code-boundary.js";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "text*" },
    text: {},
  },
  marks: {
    inlineCode: { code: true },
  },
});

describe("createInlineCodeBoundaryPlugin", () => {
  it("inserts text outside inline code at its right boundary", () => {
    const inlineCode = schema.marks.inlineCode;
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [
        schema.text("code", [inlineCode.create()]),
      ]),
    ]);
    let state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 5),
    });
    state = state.apply(state.tr.setStoredMarks([]));
    const plugin = createInlineCodeBoundaryPlugin();
    const view = {
      get state() {
        return state;
      },
      dispatch(transaction: Transaction) {
        state = state.apply(transaction);
      },
    } as unknown as EditorView;

    const handled = plugin.props.handleTextInput?.call(
      plugin,
      view,
      5,
      5,
      "x",
      () => state.tr.insertText("x", 5, 5),
    );

    expect(handled).toBe(true);
    expect(state.doc.textContent).toBe("codex");
    expect(state.doc.rangeHasMark(1, 5, inlineCode)).toBe(true);
    expect(state.doc.rangeHasMark(5, 6, inlineCode)).toBe(false);
  });
});
