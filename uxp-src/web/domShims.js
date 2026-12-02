if (!window.fetch) {
  window.fetch = function (url, options) {
    return Promise.reject(new Error("Fetch is unavailable in this UXP build"));
  };
}
