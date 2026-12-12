export type Revision = { deferredRevision?: string; at: string; content: string };
export function addRevision(
  history: Revision[] | undefined,
  content: string,
  now = new Date().toISOString(),
): Revision[] {
  const old = history ?? [];
  if (!content || content.length > 80000 || old[0]?.content === content) return old;
  return [{ at: now, content }, ...old].slice(0, 3);
}
