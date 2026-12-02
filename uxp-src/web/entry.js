import { createBridge } from "./bridge";
import { installCepEnvironment } from "./cepShim";

const bridge = createBridge();
installCepEnvironment({ bridge, files: {} });
window.addEventListener("message", (event) => {
  const data = event && event.data;
  if (typeof data === "string") bridge.receive(data);
});
if (window.uxpHost && window.uxpHost.postMessage) bridge.notify("ready", []);

import("./domShims").then(() => import("../../app_src/index.jsx"));
