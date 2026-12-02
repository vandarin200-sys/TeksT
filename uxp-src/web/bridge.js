export function createBridge() {
  const handlers = new Set();
  const pending = new Map();
  let sequence = 0;

  function receive(text) {
    let message;
    try {
      message = typeof text === "string" ? JSON.parse(text) : text;
    } catch (error) {
      return;
    }
    if (message && message.id && pending.has(message.id)) {
      const item = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) item.reject(new Error(message.error));
      else item.resolve(message.result);
      return;
    }
    handlers.forEach((handler) => {
      try {
        handler(message);
      } catch (error) {}
    });
  }

  function request(method, args) {
    return new Promise((resolve, reject) => {
      const id = "typer-" + (++sequence);
      pending.set(id, { resolve, reject });
      try {
        window.uxpHost.postMessage(JSON.stringify({ id, method, args: args || [] }));
      } catch (error) {
        pending.delete(id);
        reject(error);
      }
    });
  }

  function notify(method, args) {
    try {
      window.uxpHost.postMessage(JSON.stringify({ method, args: args || [] }));
    } catch (error) {}
  }

  function onMessage(handler) {
    handlers.add(handler);
    return () => handlers.delete(handler);
  }

  return { receive, request, notify, onMessage };
}
