function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export function buildNewNoteContent(
  path: string,
  initialContent?: string,
  createdAt: Date = new Date(),
): string {
  const title = path.split("/").pop()?.replace(/\.md$/i, "") ?? "Untitled";
  const body = initialContent?.trimStart() ?? "";

  return `# ${title}\nDate: ${formatLocalDate(createdAt)}\n\n\n${body}`;
}
