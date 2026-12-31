<script lang="ts">
  import "@milkdown/crepe/theme/common/style.css";
  import "@milkdown/crepe/theme/frame.css";
  import { onMount, onDestroy, untrack } from "svelte";
  import { Crepe } from "@milkdown/crepe";
  import { editorViewCtx, parserCtx } from "@milkdown/core";
  import { Slice } from "@milkdown/kit/prose/model";
  import {
    Plugin,
    PluginKey,
    Selection,
    type EditorState,
    type Transaction,
  } from "@milkdown/kit/prose/state";
  import { DecorationSet } from "@milkdown/kit/prose/view";
  import ImageToolbar from "$lib/components/editor/ImageToolbar.svelte";
  import WikilinkDropdown from "$lib/components/editor/WikilinkDropdown.svelte";
  import { uploadAndInsert as _uploadAndInsert, isAllowedImageType } from "$lib/components/editor/editor-upload";
  import { WIKILINK_RE, buildWikilinkDecorations } from "$lib/components/editor/wikilink-decoration";
  import { type FindOptions, computeMatches as _computeMatches } from "$lib/components/editor/find-utils";
  import { createInlineCodeBoundaryPlugin } from "$lib/components/editor/inline-code-boundary";
  import { ensureTrailingBlankParagraph } from "$lib/components/editor/trailing-blank-paragraph";

  interface EditorApi {
    insertText: (text: string) => void;
    findOccurrenceCount: (query: string, opts: FindOptions) => number;
    scrollToOccurrence: (
      query: string,
      opts: FindOptions,
      index: number,
    ) => void;
    setFindHighlights: (
      query: string,
      opts: FindOptions,
      currentIndex: number,
    ) => void;
    clearFindHighlights: () => void;
    getHtml: () => string;
    resetContent: (content: string) => void;
  }

  interface Props {
    mode: "wysiwyg" | "source";
    content: string;
    filePath: string;
    scrollTarget?: { line: number; lineText: string } | null;
    onContentChange: (content: string) => void;
    onWordCountChange: (count: number) => void;
    onReady?: (api: EditorApi) => void;
    onImageClick?: (src: string, alt: string) => void;
    onWikilinkClick?: (noteName: string) => void;
    noteSuggestions?: string[];
    workspaceId?: string | null;
    onImageUploaded?: () => void;
  }

  let {
    mode,
    content,
    filePath,
    scrollTarget = $bindable(null),
    onContentChange,
    onWordCountChange,
    onReady,
    onImageClick,
    onWikilinkClick,
    noteSuggestions = [],
    workspaceId = null,
    onImageUploaded,
  }: Props = $props();

  let milkdownContainer = $state<HTMLDivElement | null>(null);
  let textareaEl = $state<HTMLTextAreaElement | null>(null);
  let lineNumberGutterEl = $state<HTMLDivElement | null>(null);

  interface ImageToolbarState {
    rect: DOMRect;
    src: string;
    alt: string;
    pmPos: number;
  }

  interface InsertionTarget {
    from: number;
    to: number;
  }

  let imageToolbarState = $state<ImageToolbarState | null>(null);

  interface WikilinkDropdownState {
    query: string;
    fromPos: number;
    x: number;
    y: number;
    selectedIndex: number;
  }
  let wikilinkDropdown = $state<WikilinkDropdownState | null>(null);
  let dropdownSearchText = $state("");
  const wikilinkFiltered = $derived.by(() => {
    if (!wikilinkDropdown) return [] as string[];
    const q = (
      dropdownSearchText.trim() || wikilinkDropdown.query
    ).toLowerCase();
    return noteSuggestions
      .filter((p) => {
        const name = p.split("/").pop()!.replace(/\.md$/i, "").toLowerCase();
        return name.includes(q) || p.toLowerCase().includes(q);
      })
      .slice(0, 50);
  });

  let viewListenerDom: HTMLElement | null = null;
  let viewKeyupRef: (() => void) | null = null;
  let viewInputRef: (() => void) | null = null;
  let viewKeydownRef: ((e: KeyboardEvent) => void) | null = null;

  $effect(() => {
    if (!imageToolbarState) return;
    function close() {
      imageToolbarState = null;
    }
    const tid = setTimeout(
      () => window.addEventListener("pointerdown", close),
      10,
    );
    return () => {
      clearTimeout(tid);
      window.removeEventListener("pointerdown", close);
    };
  });

  let internalContent = $state(untrack(() => content));

  const sourceLineNumbers = $derived(
    internalContent.split("\n").map((_, i) => i + 1),
  );

  function syncGutterScroll() {
    if (lineNumberGutterEl && textareaEl)
      lineNumberGutterEl.scrollTop = textareaEl.scrollTop;
  }

  let crepeEditor: InstanceType<typeof Crepe> | null = null;
  let mounted = $state(false);

  let editorReady = $state(false);

  $effect(() => {
    const t = scrollTarget;
    if (editorReady && t) {
      scrollTarget = null;
      requestAnimationFrame(() => performScroll(t.line, t.lineText));
    }
  });

  function countWords(md: string): number {
    return md
      .replace(/```[\s\S]*?```/g, "")
      .replace(/`[^`]*`/g, "")
      .replace(/#+\s/g, "")
      .replace(/[*_~[\]()#>`\-+]/g, "")
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
  }

  $effect(() => {
    onWordCountChange(countWords(internalContent));
  });

  $effect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    filePath;
    const newContent = untrack(() => content);
    internalContent = newContent;
    if (untrack(() => mounted) && crepeEditor) {
      recreateEditor();
    }
  });

  async function initEditor() {
    if (!milkdownContainer) return;
    milkdownContainer.innerHTML = "";

    editorReady = false;

    crepeEditor = new Crepe({
      root: milkdownContainer,
      defaultValue: internalContent,
      featureConfigs: {
        "block-edit": {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          buildMenu: (groupBuilder: any) => {
            groupBuilder.addGroup("wiki", "Navigation").addItem("wikilink", {
              label: "Wiki Link",
              icon: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" x2="16" y1="12" y2="12"/></svg>`,
              onRun: () => {
                requestAnimationFrame(() => {
                  requestAnimationFrame(() => {
                    if (!crepeEditor || !editorReady) return;
                    try {
                      const v = crepeEditor.editor.ctx.get(editorViewCtx);
                      const { from } = v.state.selection;
                      const resolvedPos = v.state.doc.resolve(from);
                      const textBefore = resolvedPos.parent.textContent.slice(
                        0,
                        resolvedPos.parentOffset,
                      );
                      const slashRemnant = textBefore.match(/\/[^\s/]*$/);
                      const deleteFrom = slashRemnant
                        ? from - slashRemnant[0].length
                        : from;
                      v.dispatch(v.state.tr.insertText("[[", deleteFrom, from));
                      v.focus();
                      checkAndUpdateWikilinkDropdown();
                    } catch {
                      /* ignore */
                    }
                  });
                });
              },
            });
          },
        },
      },
    });

    crepeEditor.on((api) => {
      api.markdownUpdated((_ctx, markdown) => {
        if (!editorReady) return;
        const fixed = markdown.replace(/\\\[\\\[|\\\[(?=\[)/g, "[[");
        internalContent = fixed;
        onContentChange(fixed);
      });
    });

    await crepeEditor.create();
    const pmv = crepeEditor.editor.ctx.get(editorViewCtx);
    ensureTrailingBlankParagraph(pmv, internalContent);
    editorReady = true;

    try {
      viewListenerDom = pmv.dom as HTMLElement;
      viewKeyupRef = () => checkAndUpdateWikilinkDropdown();
      viewInputRef = () => checkAndUpdateWikilinkDropdown();
      viewKeydownRef = (e: KeyboardEvent) => handleWikilinkDropdownKey(e);
      viewListenerDom.addEventListener("keyup", viewKeyupRef);
      viewListenerDom.addEventListener("input", viewInputRef);
      viewListenerDom.addEventListener("keydown", viewKeydownRef, {
        capture: true,
      });
    } catch {
      /* ignore */
    }

    const wikilinkKey = new PluginKey<DecorationSet>("wikilink-highlight");
    const wikilinkPlugin = new Plugin({
      key: wikilinkKey,
      state: {
        init(_: unknown, state: EditorState) {
          return buildWikilinkDecorations(state.doc);
        },
        apply(tr: Transaction, old: DecorationSet) {
          if (!tr.docChanged) return old;
          return buildWikilinkDecorations(tr.doc);
        },
      },
      props: {
        decorations(state: EditorState) {
          return wikilinkKey.getState(state) ?? null;
        },
      },
    });
    const newState = pmv.state.reconfigure({
      plugins: [
        ...pmv.state.plugins,
        wikilinkPlugin,
        createInlineCodeBoundaryPlugin(),
      ],
    });
    pmv.updateState(newState);
  }

  async function recreateEditor() {
    if (crepeEditor) {
      await crepeEditor.destroy();
      crepeEditor = null;
    }
    await initEditor();
  }

  function destroyEditor() {
    clearFindHighlights();
    wikilinkDropdown = null;
    if (viewListenerDom) {
      if (viewKeyupRef)
        viewListenerDom.removeEventListener("keyup", viewKeyupRef);
      if (viewInputRef)
        viewListenerDom.removeEventListener("input", viewInputRef);
      if (viewKeydownRef)
        viewListenerDom.removeEventListener("keydown", viewKeydownRef, {
          capture: true,
        });
      viewListenerDom = null;
      viewKeyupRef = null;
      viewInputRef = null;
      viewKeydownRef = null;
    }
    if (crepeEditor) {
      editorReady = false;
      crepeEditor.destroy().catch(() => {});
      crepeEditor = null;
    }
  }

  $effect(() => {
    if (untrack(() => !mounted)) return;
    if (mode === "wysiwyg") {
      initEditor();
    } else {
      destroyEditor();
    }
  });

  interface WikiRange {
    start: number;
    end: number;
    name: string;
  }
  let wikilinkPositions: WikiRange[] = [];

  function updateWikilinkClickPositions() {
    if (!crepeEditor || !editorReady) {
      wikilinkPositions = [];
      return;
    }
    const newPositions: WikiRange[] = [];
    try {
      const view = crepeEditor.editor.ctx.get(editorViewCtx);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      view.state.doc.descendants((node: any, pos: number) => {
        if (!node.isText || !node.text) return;
        WIKILINK_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = WIKILINK_RE.exec(node.text)) !== null) {
          const start = pos + m.index;
          const end = start + m[0].length;
          newPositions.push({ start, end, name: m[1].trim() });
        }
      });
    } catch {
      /* ignore */
    }
    wikilinkPositions = newPositions;
  }

  $effect(() => {
    if (editorReady && mode === "wysiwyg") {
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      internalContent;
      requestAnimationFrame(() => updateWikilinkClickPositions());
    }
  });

  function deleteImageAtPos(pmPos: number, imgSrc?: string): void {
    if (!crepeEditor || !editorReady) return;
    try {
      const view = crepeEditor.editor.ctx.get(editorViewCtx);
      if (imgSrc) {
        const imgFilename = imgSrc.split("/").pop() ?? "";
        let deleted = false;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        view.state.doc.descendants((n: any, pos: number) => {
          if (deleted) return false;
          const nSrc: string = (n.attrs?.src as string) ?? "";
          if (!nSrc) return;
          if (
            nSrc === imgSrc ||
            nSrc.endsWith(imgFilename) ||
            imgSrc.endsWith(nSrc) ||
            imgSrc.includes(nSrc)
          ) {
            view.dispatch(view.state.tr.delete(pos, pos + n.nodeSize));
            deleted = true;
            return false;
          }
        });
        if (deleted) return;
      }
      if (pmPos >= 0) {
        const node = view.state.doc.nodeAt(pmPos);
        if (
          node &&
          (node.type.name === "image" || node.type.name === "image-block")
        ) {
          view.dispatch(view.state.tr.delete(pmPos, pmPos + node.nodeSize));
        }
      }
    } catch {
      /* ignore stale state */
    }
  }

  function getHtml(): string {
    if (mode === "wysiwyg" && milkdownContainer) {
      return milkdownContainer.querySelector(".milkdown")?.innerHTML ?? "";
    }
    return "";
  }


  function checkAndUpdateWikilinkDropdown() {
    if (!crepeEditor || !editorReady) {
      wikilinkDropdown = null;
      return;
    }
    try {
      const view = crepeEditor.editor.ctx.get(editorViewCtx);
      const { from } = view.state.selection;
      const resolvedPos = view.state.doc.resolve(from);
      const textBefore = resolvedPos.parent.textContent.slice(
        0,
        resolvedPos.parentOffset,
      );
      const match = textBefore.match(/\[\[([^\][\n]*)$/);
      if (!match) {
        wikilinkDropdown = null;
        return;
      }
      const query = match[1];
      const coords = view.coordsAtPos(from);
      const prev = wikilinkDropdown;
      const sameQuery = prev !== null && prev.query === query;
      wikilinkDropdown = {
        query,
        fromPos: from - match[0].length,
        x: coords.left,
        y: coords.bottom,
        selectedIndex: sameQuery ? prev!.selectedIndex : 0,
      };
    } catch {
      wikilinkDropdown = null;
    }
  }

  function selectWikilinkSuggestion(notePath: string) {
    if (!crepeEditor || !editorReady || !wikilinkDropdown) return;
    const noteName = notePath.split("/").pop()!.replace(/\.md$/i, "");
    try {
      const view = crepeEditor.editor.ctx.get(editorViewCtx);
      const { from } = view.state.selection;
      const { fromPos } = wikilinkDropdown;
      const tr = view.state.tr.insertText(`[[${noteName}]]`, fromPos, from);
      view.dispatch(tr);
      view.focus();
    } catch {
      /* ignore */
    }
    wikilinkDropdown = null;
  }

  function handleWikilinkDropdownKey(e: KeyboardEvent) {
    if (
      e.key === "Backspace" &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey &&
      crepeEditor &&
      editorReady
    ) {
      try {
        const view = crepeEditor.editor.ctx.get(editorViewCtx);
        const { from, to } = view.state.selection;
        if (from === to) {
          const hit = wikilinkPositions.find(
            (r) => from > r.start && from <= r.end,
          );
          if (hit) {
            e.preventDefault();
            e.stopPropagation();
            view.dispatch(view.state.tr.delete(hit.start, hit.end));
            wikilinkDropdown = null;
            return;
          }
        }
      } catch {
        /* ignore */
      }
    }

    if (!wikilinkDropdown || wikilinkFiltered.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      wikilinkDropdown = {
        ...wikilinkDropdown,
        selectedIndex: Math.min(
          wikilinkDropdown.selectedIndex + 1,
          wikilinkFiltered.length - 1,
        ),
      };
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      wikilinkDropdown = {
        ...wikilinkDropdown,
        selectedIndex: Math.max(wikilinkDropdown.selectedIndex - 1, 0),
      };
    } else if (
      (e.key === "Enter" || e.key === "Tab") &&
      wikilinkFiltered[wikilinkDropdown.selectedIndex]
    ) {
      e.preventDefault();
      e.stopPropagation();
      selectWikilinkSuggestion(
        wikilinkFiltered[wikilinkDropdown.selectedIndex],
      );
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      wikilinkDropdown = null;
    }
  }

  $effect(() => {
    if (!wikilinkDropdown) return;
    function closeDropdown() {
      wikilinkDropdown = null;
    }
    const tid = setTimeout(
      () => window.addEventListener("pointerdown", closeDropdown),
      10,
    );
    return () => {
      clearTimeout(tid);
      window.removeEventListener("pointerdown", closeDropdown);
    };
  });
  $effect(() => {
    if (!wikilinkDropdown) {
      dropdownSearchText = "";
    }
  });

  function handleEditorClick(e: MouseEvent) {
    if (
      onWikilinkClick &&
      wikilinkPositions.length > 0 &&
      crepeEditor &&
      editorReady
    ) {
      try {
        const view = crepeEditor.editor.ctx.get(editorViewCtx);
        const coords = view.posAtCoords({ left: e.clientX, top: e.clientY });
        if (coords) {
          const hit = wikilinkPositions.find(
            (r) => coords.pos >= r.start && coords.pos < r.end,
          );
          if (hit) {
            e.preventDefault();
            onWikilinkClick(hit.name);
          }
        }
      } catch {
        /* ignore */
      }
    }
  }

  function handleEditorMouseOver(e: MouseEvent) {
    if (mode !== "wysiwyg") return;
    const target = e.target as HTMLElement;
    if (target.tagName !== "IMG") return;
    const img = target as HTMLImageElement;
    const r = img.getBoundingClientRect();
    if (
      imageToolbarState &&
      Math.abs(imageToolbarState.rect.top - r.top) < 1 &&
      imageToolbarState.src === img.src
    )
      return;
    let pmPos = -1;
    if (crepeEditor && editorReady) {
      try {
        const view = crepeEditor.editor.ctx.get(editorViewCtx);
        pmPos = view.posAtDOM(img, 0);
      } catch {
        /* ignore */
      }
    }
    imageToolbarState = { rect: r, src: img.src, alt: img.alt, pmPos };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cssHL = (CSS as any)?.highlights as
    | { set(k: string, v: unknown): void; delete(k: string): void }
    | undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const HighlightCtor = (globalThis as any).Highlight as
    | (new (...r: Range[]) => unknown)
    | undefined;

  function setFindHighlights(
    query: string,
    opts: FindOptions,
    currentIndex: number,
  ) {
    clearFindHighlights();
    if (!query || mode !== "wysiwyg" || !crepeEditor || !editorReady) return;
    if (!cssHL || !HighlightCtor) return;
    try {
      const view = crepeEditor.editor.ctx.get(editorViewCtx);
      const allRanges: Range[] = [];
      let seen = 0;
      let curRange: Range | null = null;
      view.state.doc.descendants((node, pos) => {
        if (!node.isText || !node.text) return;
        const matches = computeMatches(node.text, query, opts);
        for (const m of matches) {
          try {
            const s = view.domAtPos(pos + m.start);
            const e = view.domAtPos(pos + m.end);
            const range = new Range();
            range.setStart(s.node, s.offset);
            range.setEnd(e.node, e.offset);
            allRanges.push(range);
            if (seen === currentIndex) curRange = range;
            seen++;
          } catch {
            /* stale DOM - skip */
          }
        }
      });
      if (allRanges.length === 0) return;
      cssHL.set("fd-all", new HighlightCtor(...allRanges));
      if (curRange) cssHL.set("fd-cur", new HighlightCtor(curRange));
    } catch {
      /* ignore */
    }
  }

  function clearFindHighlights() {
    if (!cssHL) return;
    try {
      cssHL.delete("fd-all");
      cssHL.delete("fd-cur");
      cssHL.delete("fd-flash");
    } catch {
      /* ignore */
    }
  }

  function flashWYSIWYG(lineText: string) {
    if (!cssHL || !HighlightCtor || !crepeEditor || !editorReady) return;
    const trimmed = lineText.trim();
    if (!trimmed) return;
    try {
      const view = crepeEditor.editor.ctx.get(editorViewCtx);
      let done = false;
      view.state.doc.descendants((node, pos) => {
        if (done || !node.isText || !node.text) return;
        const idx = node.text.indexOf(trimmed);
        if (idx === -1) return;
        try {
          const s = view.domAtPos(pos + idx);
          const e = view.domAtPos(pos + idx + trimmed.length);
          const range = new Range();
          range.setStart(s.node, s.offset);
          range.setEnd(e.node, e.offset);
          cssHL.set("fd-flash", new HighlightCtor(range));
          done = true;
          return false;
        } catch {
          /* skip */
        }
      });
      if (!done) return;
      setTimeout(() => {
        try {
          cssHL!.delete("fd-flash");
        } catch {
          /* ignore */
        }
      }, 1800);
    } catch {
      /* ignore */
    }
  }

  function computeMatches(
    text: string,
    query: string,
    opts: FindOptions,
  ): Array<{ start: number; end: number }> {
    return _computeMatches(text, query, opts);
  }

  function findOccurrenceCount(query: string, opts: FindOptions): number {
    if (!query) return 0;
    if (mode === "source") {
      return computeMatches(internalContent, query, opts).length;
    }
    if (!crepeEditor || !editorReady) return 0;
    try {
      const view = crepeEditor.editor.ctx.get(editorViewCtx);
      let count = 0;
      view.state.doc.descendants((node) => {
        if (node.isText && node.text)
          count += computeMatches(node.text, query, opts).length;
      });
      return count;
    } catch {
      return 0;
    }
  }

  function scrollToOccurrence(query: string, opts: FindOptions, index: number) {
    if (mode === "source") {
      const matches = computeMatches(internalContent, query, opts);
      const m = matches[index];
      if (!m || !textareaEl) return;
      textareaEl.focus();
      textareaEl.setSelectionRange(m.start, m.end);
      const linesBeforeMatch = internalContent
        .slice(0, m.start)
        .split("\n").length;
      const lh = parseFloat(getComputedStyle(textareaEl).lineHeight) || 21;
      textareaEl.scrollTop = Math.max(0, linesBeforeMatch - 4) * lh;
      return;
    }
    if (!crepeEditor || !editorReady) return;
    try {
      const view = crepeEditor.editor.ctx.get(editorViewCtx);
      let seen = 0;
      let found = false;
      view.state.doc.descendants((node, pos) => {
        if (found || !node.isText || !node.text) return;
        const segMatches = computeMatches(node.text, query, opts);
        if (seen + segMatches.length > index) {
          const local = index - seen;
          const pmPos = pos + segMatches[local].start;
          try {
            const domInfo = view.domAtPos(pmPos);
            const el =
              domInfo.node instanceof Element
                ? domInfo.node
                : domInfo.node.parentElement;
            el?.scrollIntoView({ behavior: "smooth", block: "center" });
          } catch {
            /* ignore */
          }
          found = true;
          return false;
        }
        seen += segMatches.length;
      });
    } catch {
      /* ignore */
    }
    setFindHighlights(query, opts, index);
  }

  function performScroll(line: number, lineText: string) {
    if (mode === "wysiwyg") {
      scrollWYSIWYG(lineText);
      flashWYSIWYG(lineText);
    } else {
      scrollSource(line);
    }
  }

  function scrollWYSIWYG(lineText: string) {
    if (!crepeEditor || !editorReady) return;
    const trimmed = lineText.trim();
    if (!trimmed) return;
    try {
      const view = crepeEditor.editor.ctx.get(editorViewCtx);
      let scrolled = false;
      view.state.doc.descendants((node, pos) => {
        if (scrolled) return false;
        if (node.isText && node.text?.includes(trimmed)) {
          try {
            const domInfo = view.domAtPos(pos);
            const el =
              domInfo.node instanceof Element
                ? domInfo.node
                : domInfo.node.parentElement;
            el?.scrollIntoView({ behavior: "smooth", block: "center" });
          } catch {
            // ignore DOM errors
          }
          scrolled = true;
          return false;
        }
      });
    } catch {
      // ignore
    }
  }

  function scrollSource(line: number) {
    if (!textareaEl) return;
    const lines = internalContent.split("\n");
    let offset = 0;
    for (let i = 0; i < line - 1 && i < lines.length; i++) {
      offset += lines[i].length + 1;
    }
    const end = offset + (lines[line - 1]?.length ?? 0);
    textareaEl.focus();
    textareaEl.setSelectionRange(offset, end);
    const lh = parseFloat(getComputedStyle(textareaEl).lineHeight) || 21;
    textareaEl.scrollTop = Math.max(0, line - 4) * lh;
  }

  function getInsertionTarget(): InsertionTarget | null {
    if (mode === "wysiwyg" && crepeEditor) {
      const { from, to } = crepeEditor.editor.ctx.get(editorViewCtx).state.selection;
      return { from, to };
    }
    if (textareaEl) {
      return {
        from: textareaEl.selectionStart ?? internalContent.length,
        to: textareaEl.selectionEnd ?? internalContent.length,
      };
    }
    return null;
  }

  function insertText(text: string, target: InsertionTarget | null = null) {
    if (mode === "wysiwyg" && crepeEditor) {
      try {
        const view = crepeEditor.editor.ctx.get(editorViewCtx);
        const parser = crepeEditor.editor.ctx.get(parserCtx);
        const parsed = parser(text);
        if (parsed) {
          const { state } = view;
          const insertion = target ?? {
            from: state.selection.from,
            to: state.selection.to,
          };
          const maxPosition = state.doc.content.size;
          const from = Math.min(insertion.from, maxPosition);
          const to = Math.min(Math.max(insertion.to, from), maxPosition);
          const transaction = state.tr.replaceRange(
            from,
            to,
            Slice.maxOpen(parsed.content),
          );
          const selectionPosition = transaction.mapping.map(from, 1);
          transaction.setSelection(
            Selection.near(transaction.doc.resolve(selectionPosition)),
          );
          view.dispatch(transaction.scrollIntoView());
          view.focus();
        }
        return;
      } catch {
        // fall through to textarea fallback
      }
    }
    if (textareaEl) {
      const insertion = target ?? {
        from: textareaEl.selectionStart ?? internalContent.length,
        to: textareaEl.selectionEnd ?? internalContent.length,
      };
      const start = Math.min(insertion.from, internalContent.length);
      const end = Math.min(Math.max(insertion.to, start), internalContent.length);
      const newContent =
        internalContent.slice(0, start) + text + internalContent.slice(end);
      internalContent = newContent;
      onContentChange(newContent);
      requestAnimationFrame(() => {
        if (!textareaEl) return;
        textareaEl.setSelectionRange(start + text.length, start + text.length);
        textareaEl.focus();
      });
    }
  }

  function resetContent(newContent: string) {
    internalContent = newContent;
    if (mode === "wysiwyg" && crepeEditor && editorReady) {
      recreateEditor();
    }
  }

  async function uploadAndInsert(
    file: File,
    wsId: string | null = null,
    target: InsertionTarget | null = getInsertionTarget(),
  ) {
    await _uploadAndInsert(
      file,
      wsId,
      (text) => insertText(text, target),
      onImageUploaded,
    );
  }

  async function handlePaste(e: ClipboardEvent) {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageItem = items.find((item) => isAllowedImageType(item.type));
    if (!imageItem) return;
    e.preventDefault();
    e.stopPropagation();
    const blob = imageItem.getAsFile();
    if (blob) {
      await uploadAndInsert(blob, workspaceId, getInsertionTarget());
    }
  }

  function handleDragover(e: DragEvent) {
    if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) {
      e.preventDefault();
    }
  }

  async function handleDrop(e: DragEvent) {
    const files = Array.from(e.dataTransfer?.files ?? []);
    const imageFile = files.find((f) => isAllowedImageType(f.type));
    if (!imageFile) return;
    e.preventDefault();
    e.stopPropagation();
    let target = getInsertionTarget();
    if (mode === "wysiwyg" && crepeEditor) {
      const view = crepeEditor.editor.ctx.get(editorViewCtx);
      const dropPosition = view.posAtCoords({
        left: e.clientX,
        top: e.clientY,
      });
      if (dropPosition) {
        target = { from: dropPosition.pos, to: dropPosition.pos };
      }
    }
    await uploadAndInsert(imageFile, workspaceId, target);
  }

  onMount(async () => {
    mounted = true;
    if (mode === "wysiwyg") {
      await initEditor();
    }
    onReady?.({
      insertText,
      findOccurrenceCount,
      scrollToOccurrence,
      setFindHighlights,
      clearFindHighlights,
      getHtml,
      resetContent,
    });
  });

  onDestroy(() => {
    destroyEditor();
  });
</script>

<div
  class="relative flex h-full w-full flex-col"
  onpastecapture={handlePaste}
  ondragovercapture={handleDragover}
  ondropcapture={handleDrop}
  role="none"
>
>
  <!-- svelte-ignore a11y_mouse_events_have_key_events -->
  <div
    bind:this={milkdownContainer}
    style:display={mode === "wysiwyg" ? "" : "none"}
    class="milkdown-editor prose prose-sm dark:prose-invert max-w-none h-full w-full overflow-y-auto px-8 py-6
           text-foreground selection:bg-primary/20"
    onclick={handleEditorClick}
    onmouseover={handleEditorMouseOver}
    role="none"
  ></div>
>
  {#if imageToolbarState && mode === "wysiwyg"}
    <ImageToolbar
      rect={imageToolbarState.rect}
      onOpenLightbox={() => {
        const src = imageToolbarState!.src;
        const alt = imageToolbarState!.alt;
        imageToolbarState = null;
        onImageClick?.(src, alt);
      }}
      onDelete={() => {
        const pmPos = imageToolbarState!.pmPos;
        const src = imageToolbarState!.src;
        imageToolbarState = null;
        deleteImageAtPos(pmPos, src);
      }}
      onClose={() => (imageToolbarState = null)}
    />
  {/if}

>
  <div
    style:display={mode === "source" ? "flex" : "none"}
    class="h-full w-full overflow-hidden font-mono text-sm leading-relaxed"
  >
>
    <div
      bind:this={lineNumberGutterEl}
      class="select-none overflow-hidden border-r border-border bg-muted/20 py-6 pr-3 pl-4 text-right text-muted-foreground"
      style="min-width: 3rem;"
      aria-hidden="true"
    >
      {#each sourceLineNumbers as n}
        <div>{n}</div>
      {/each}
    </div>
>
    <textarea
      bind:this={textareaEl}
      class="flex-1 resize-none bg-transparent py-6 pr-8 pl-4 text-foreground outline-none"
      value={internalContent}
      oninput={(e) => {
        internalContent = e.currentTarget.value;
        onContentChange(e.currentTarget.value);
      }}
      onscroll={syncGutterScroll}
      spellcheck={false}
    ></textarea>
  </div>

>
  {#if wikilinkDropdown && mode === "wysiwyg"}
    <WikilinkDropdown
      x={wikilinkDropdown.x}
      y={wikilinkDropdown.y}
      filtered={wikilinkFiltered}
      selectedIndex={wikilinkDropdown.selectedIndex}
      searchText={dropdownSearchText}
      onSelect={selectWikilinkSuggestion}
      onClose={() => (wikilinkDropdown = null)}
      onSelectedIndexChange={(i) => {
        if (wikilinkDropdown)
          wikilinkDropdown = { ...wikilinkDropdown, selectedIndex: i };
      }}
      onSearchTextChange={(t) => (dropdownSearchText = t)}
    />
  {/if}
</div>

<style>
  :global(.milkdown-editor .crepe),
  :global(.milkdown-editor .crepe-editor) {
    background: transparent !important;
    box-shadow: none !important;
  }

  :global(.milkdown-editor .milkdown) {
    outline: none;
    min-height: 100%;
    padding: 0;
    background: transparent !important;
    color: hsl(var(--foreground)) !important;
  }

  :global(.milkdown-editor .milkdown .ProseMirror) {
    outline: none;
    min-height: calc(100vh - 120px);
    padding: 0;
    background: transparent !important;
    color: hsl(var(--foreground)) !important;
    caret-color: hsl(var(--foreground));
  }

  :global(.milkdown-editor .math-inline) {
    font-size: 0.95em;
  }

  :global(.milkdown-editor .math-block) {
    overflow-x: auto;
    padding: 0.5rem 0;
  }

  :global(.milkdown-editor pre) {
    border-radius: 0.375rem;
    padding: 1rem;
    overflow-x: auto;
  }

  :global(.milkdown-editor input[type="checkbox"]) {
    cursor: pointer;
  }

  :global(.milkdown-editor .crepe-toolbar),
  :global(.milkdown-editor .block-edit-main),
  :global(.milkdown-editor .tableTooltip),
  :global(.milkdown-editor [data-tippy-root]) {
    z-index: 40 !important;
  }

  :global(::highlight(fd-all)) {
    background-color: rgba(234, 179, 8, 0.28);
  }
  :global(::highlight(fd-cur)) {
    background-color: rgba(234, 179, 8, 0.85);
    color: rgb(23, 23, 23);
  }
  :global(::highlight(fd-flash)) {
    background-color: rgba(234, 179, 8, 0.5);
  }

  :global(.milkdown-editor .wikilink-bracket) {
    font-size: 0;
    line-height: 0;
  }
  :global(.milkdown-editor .wikilink-name) {
    color: hsl(var(--primary));
    text-decoration: underline dashed;
    cursor: pointer;
    border-radius: 2px;
    padding: 0 2px;
  }
  :global(.milkdown-editor .wikilink-name:hover) {
    background-color: rgba(99, 102, 241, 0.12);
    text-decoration: underline solid;
  }

  :global(.milkdown-editor img) {
    cursor: zoom-in;
    border-radius: 0.375rem;
    max-width: 100%;
  }

  :global(.milkdown-editor img[title="align-left"]) {
    display: block;
    margin-right: auto;
  }
  :global(.milkdown-editor img[title="align-center"]) {
    display: block;
    margin-left: auto;
    margin-right: auto;
  }
  :global(.milkdown-editor img[title="align-right"]) {
    display: block;
    margin-left: auto;
  }
</style>
