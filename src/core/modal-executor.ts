export interface ModalOptions {
  commandName?: string;
}

export async function executeModal<T>(
  operation: () => T | Promise<T>,
  options: ModalOptions = {}
): Promise<T> {
  const photoshop = require("photoshop");
  const core = photoshop.core;
  if (!core?.executeAsModal) {
    throw new Error("Photoshop modal execution is unavailable.");
  }
  return core.executeAsModal(operation, {
    commandName: options.commandName || "TeksT operation",
  });
}
