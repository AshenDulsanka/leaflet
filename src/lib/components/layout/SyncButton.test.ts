// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

import SyncButton from "./SyncButton.svelte";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SyncButton", () => {
  it("refreshes sync status after a local save", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            initialized: true,
            hasRemote: true,
            dirty: false,
            ahead: 0,
            behind: 0,
            recommendation: "none",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            initialized: true,
            hasRemote: true,
            dirty: true,
            ahead: 0,
            behind: 0,
            recommendation: "push",
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { rerender } = render(SyncButton, { refreshSignal: 0 });

    const pushButton = await screen.findByRole("button", {
      name: "Push changes",
    });
    expect(pushButton.hasAttribute("disabled")).toBe(true);

    await rerender({ refreshSignal: 1 });

    await waitFor(() =>
      expect(pushButton.hasAttribute("disabled")).toBe(false),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
