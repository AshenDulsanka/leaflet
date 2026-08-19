// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CommandPalette from "./CommandPalette.svelte";

describe("CommandPalette workspace tools", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("[]", {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("hides CVSS when no eligible workspace callback is provided", () => {
    render(CommandPalette, { onClose: vi.fn(), onInsert: vi.fn() });

    expect(
      screen.queryByRole("button", { name: "Open CVSS Calculator" }),
    ).toBeNull();
  });

  it("opens CVSS when an eligible workspace callback is provided", async () => {
    const onClose = vi.fn();
    const onOpenCvss = vi.fn();
    render(CommandPalette, {
      onClose,
      onInsert: vi.fn(),
      onOpenCvss,
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Open CVSS Calculator" }),
    );

    expect(onOpenCvss).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
