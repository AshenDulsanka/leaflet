import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { getNotesDir, moveNote, safePath } from "$lib/server/notes";

const TEST_DIR = join(tmpdir(), "leaflet-notes-test");

describe("getNotesDir", () => {
  it("throws when NOTES_DIR is not set", () => {
    const prev = process.env.NOTES_DIR;
    delete process.env.NOTES_DIR;
    expect(() => getNotesDir()).toThrow(
      "NOTES_DIR environment variable is not set",
    );
    if (prev !== undefined) process.env.NOTES_DIR = prev;
  });

  it("returns the configured directory", () => {
    process.env.NOTES_DIR = TEST_DIR;
    expect(getNotesDir()).toBe(TEST_DIR);
    delete process.env.NOTES_DIR;
  });
});

describe("safePath", () => {
  beforeEach(() => {
    process.env.NOTES_DIR = TEST_DIR;
  });

  afterEach(() => {
    delete process.env.NOTES_DIR;
  });

  it("resolves a valid relative path within the notes dir", () => {
    const result = safePath("workspace/note.md");
    expect(result).toBe(join(TEST_DIR, "workspace", "note.md"));
  });

  it("throws on a path traversal attempt", () => {
    expect(() => safePath("../../etc/passwd")).toThrow(
      "Path traversal attempt detected",
    );
  });
});

describe("moveNote", () => {
  let notesDir: string;

  beforeEach(async () => {
    notesDir = await fs.mkdtemp(join(tmpdir(), "leaflet-move-test-"));
    process.env.NOTES_DIR = notesDir;
  });

  afterEach(async () => {
    delete process.env.NOTES_DIR;
    await fs.rm(notesDir, { recursive: true, force: true });
  });

  it("preserves both notes when the destination already exists", async () => {
    await fs.mkdir(join(notesDir, "group", "section"), { recursive: true });
    await fs.writeFile(join(notesDir, "group", "section", "note.md"), "source");
    await fs.writeFile(join(notesDir, "group", "note.md"), "destination");

    await expect(
      moveNote("group/section/note.md", "group/note.md"),
    ).rejects.toMatchObject({ code: "EEXIST" });
    await expect(
      fs.readFile(join(notesDir, "group", "section", "note.md"), "utf-8"),
    ).resolves.toBe("source");
    await expect(
      fs.readFile(join(notesDir, "group", "note.md"), "utf-8"),
    ).resolves.toBe("destination");
  });

  it("serializes concurrent moves to the same destination", async () => {
    await fs.writeFile(join(notesDir, "first.md"), "first");
    await fs.writeFile(join(notesDir, "second.md"), "second");

    const results = await Promise.allSettled([
      moveNote("first.md", "target.md"),
      moveNote("second.md", "target.md"),
    ]);

    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    await expect(
      fs.readFile(join(notesDir, "target.md"), "utf-8"),
    ).resolves.toBe("first");
    await expect(
      fs.readFile(join(notesDir, "second.md"), "utf-8"),
    ).resolves.toBe("second");
  });
});
