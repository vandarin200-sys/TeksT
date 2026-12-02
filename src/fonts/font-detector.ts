export interface DetectedFont {
  name: string;
  postScriptName: string;
}

export class FontDetector {
  detect(fonts: unknown[]): DetectedFont[] {
    const unique = new Map<string, DetectedFont>();
    for (const value of fonts as any[]) {
      const name = typeof value === "string" ? value : value?.name;
      const postScriptName = typeof value === "string" ? value : value?.postScriptName || value?.name;
      if (typeof name !== "string" || typeof postScriptName !== "string") continue;
      const safeName = name.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 160);
      const safePostScriptName = postScriptName.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 160);
      if (safeName && safePostScriptName) unique.set(safePostScriptName, { name: safeName, postScriptName: safePostScriptName });
    }
    return Array.from(unique.values()).sort((a, b) => a.name.localeCompare(b.name));
  }
}
