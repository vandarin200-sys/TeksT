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
      if (name && postScriptName) unique.set(postScriptName, { name, postScriptName });
    }
    return Array.from(unique.values()).sort((a, b) => a.name.localeCompare(b.name));
  }
}
