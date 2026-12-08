export const MEDIA_KEY: RegExp;
export function addReferencedKeys(into: Set<string>, doc: unknown): Set<string>;
export function findOrphans(
  remoteFiles: Array<{ key: string; modifiedAt: Date | null }>,
  referenced: Set<string>,
  options: { minAgeMs: number; now?: number },
): {
  orphans: string[];
  skipped: { referenced: number; tooNew: number; unknownAge: number; unsafeName: number };
};
