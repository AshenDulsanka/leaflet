import type { EditorView } from "@milkdown/kit/prose/view";

export function ensureTrailingBlankParagraph(
  view: EditorView,
  markdown: string,
): boolean {
  const trailingNewlines = markdown.match(/\n+$/)?.[0].length ?? 0;
  const requestedParagraphs = Math.max(0, trailingNewlines - 1);
  if (requestedParagraphs === 0) return false;

  const { state } = view;
  const paragraph = state.schema.nodes.paragraph;
  if (!paragraph) return false;

  let existingParagraphs = 0;
  for (let index = state.doc.childCount - 1; index >= 0; index -= 1) {
    const node = state.doc.child(index);
    if (node.type !== paragraph || node.content.size !== 0) break;
    existingParagraphs += 1;
  }

  const paragraphsToAdd = requestedParagraphs - existingParagraphs;
  if (paragraphsToAdd <= 0) return false;

  let transaction = state.tr;
  for (let index = 0; index < paragraphsToAdd; index += 1) {
    const trailingParagraph = paragraph.createAndFill();
    if (!trailingParagraph) return false;
    transaction = transaction.insert(
      transaction.doc.content.size,
      trailingParagraph,
    );
  }

  view.dispatch(transaction);
  return true;
}
