import { Plugin } from "@milkdown/kit/prose/state";

export function createInlineCodeBoundaryPlugin(): Plugin {
  return new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        const { state } = view;
        const inlineCode = state.schema.marks.inlineCode;

        if (
          !inlineCode ||
          from !== to ||
          inlineCode.isInSet(state.storedMarks ?? [])
        ) {
          return false;
        }

        const position = state.doc.resolve(from);
        const codeBefore = inlineCode.isInSet(position.nodeBefore?.marks ?? []);
        const codeAfter = inlineCode.isInSet(position.nodeAfter?.marks ?? []);

        if (!codeBefore || codeAfter) {
          return false;
        }

        const marks = (state.storedMarks ?? position.marks()).filter(
          (mark) => mark.type !== inlineCode,
        );
        view.dispatch(
          state.tr.setStoredMarks(marks).insertText(text, from, to),
        );
        return true;
      },
    },
  });
}
