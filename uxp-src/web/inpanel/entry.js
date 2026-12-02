import "./style.scss";

export function run() {
  const channel = window.__typerInPanel;
  const bridge = {
    notify(method, args) {
      if (channel) channel.toHost(JSON.stringify({ method, args: args || [] }));
    },
    request(method, args) {
      return new Promise((resolve, reject) => {
        const id = "inpanel-" + String(Date.now()) + "-" + String(Math.random());
        bridge._pending = bridge._pending || new Map();
        bridge._pending.set(id, { resolve, reject });
        this.notify(method, args);
      });
    },
  };
  if (channel) {
    channel.toPanel = (text) => {
      let message;
      try { message = JSON.parse(text); } catch (error) { return; }
      if (message && bridge._pending) {
        for (const [id, item] of bridge._pending) {
          bridge._pending.delete(id);
          if (message.error) item.reject(new Error(message.error));
          else item.resolve(message.result);
          break;
        }
      }
    };
  }
  import("../cepShim").then(({ installCepEnvironment }) => {
    installCepEnvironment({ bridge, files: {} });
    import("../../../app_src/index.jsx");
  });
}
