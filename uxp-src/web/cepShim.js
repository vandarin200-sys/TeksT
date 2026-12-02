export function installCepEnvironment(options) {
  const bridge = options.bridge;
  const storage = options.files || {};
  const root = "/TeksT";

  const mirror = {
    read(name) {
      if (Object.prototype.hasOwnProperty.call(storage, name)) return storage[name];
      return undefined;
    },
  };

  window.cep = window.cep || {};
  window.cep.encoding = window.cep.encoding || { UTF8: "UTF8", Base64: "Base64" };
  window.cep.fs = {
    ERR_NO_ERROR: 0,
    ERR_NOT_FOUND: "ENOENT",
    readFile(path) {
      const name = String(path).split("/").pop();
      if (Object.prototype.hasOwnProperty.call(storage, name)) return { err: 0, data: storage[name] };
      return { err: "ENOENT", data: "" };
    },
    writeFile(path, data) {
      const name = String(path).split("/").pop();
      storage[name] = data;
      bridge.notify("writeMirror", [name, data]);
      return { err: 0 };
    },
    deleteFile(path) {
      const name = String(path).split("/").pop();
      if (!Object.prototype.hasOwnProperty.call(storage, name)) return { err: "ENOENT" };
      delete storage[name];
      bridge.notify("deleteMirror", [name]);
      return { err: 0 };
    },
    showOpenDialogEx() { return Promise.resolve({ err: 0, data: [] }); },
    showSaveDialogEx() { return Promise.resolve({ err: 0, data: "" }); },
  };

  window.CSInterface = window.CSInterface || function CSInterface() {};
  window.CSInterface.prototype.getSystemPath = function () { return root; };
  window.CSInterface.prototype.evalScript = function (script, callback) {
    bridge.request("evalScript", [script]).then((value) => callback && callback(value), (error) => callback && callback(String(error)));
  };
  window.CSInterface.prototype.addEventListener = function (name, handler) {
    bridge.onMessage((message) => {
      if (message && message.event === name) handler({ data: message.data });
    });
  };
  window.CSInterface.prototype.removeEventListener = function () {};
  window.CSInterface.prototype.getExtensionID = function () { return "typer"; };
  window.CSInterface.prototype.initResourceBundle = function () { return options.locales || {}; };
}
