const path = require("path");
const webpack = require("webpack");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const root = __dirname;
const repairScript = require("fs").readFileSync(path.join(root, "installer/repair_uxp_webview_win.ps1"), "utf8");
const windowsLauncher = require("fs").existsSync(path.join(root, "uxp-src/native/typer-keys-win.json"))
  ? require("fs").readFileSync(path.join(root, "uxp-src/native/typer-keys-win.json"), "utf8")
  : "{}";

const hostDefinitions = (env) => ({
  TYPER_DEV: JSON.stringify(Boolean(env && env.dev)),
  TYPER_TRACE: JSON.stringify(Boolean(env && env.trace)),
  TYPER_DIAGNOSTIC: JSON.stringify(Boolean(env && env.diagnostic)),
  TYPER_MAC: JSON.stringify(Boolean(env && env.mac)),
  TYPER_ADDON: JSON.stringify(Boolean(env && env.addon)),
  TYPER_WINDOWS_READER: JSON.stringify(false),
  TYPER_WEBVIEW_REPAIR_SCRIPT: JSON.stringify(repairScript),
  TYPER_WEBVIEW_REPAIR_ID: JSON.stringify("0123456789abcdef0123456789abcdef"),
  TYPER_WINDOWS_LAUNCHER: JSON.stringify(windowsLauncher),
});

const babelRule = {
  test: /\.jsx?$/,
  exclude: /node_modules/,
  use: {
    loader: "babel-loader",
    options: {
      presets: ["@babel/preset-env", "@babel/preset-react"],
    },
  },
};

const commonRules = [
  babelRule,
  {
    test: /\.s[ac]ss$/i,
    use: [MiniCssExtractPlugin.loader, "css-loader", "postcss-loader", "sass-loader"],
  },
  {
    test: /\.css$/i,
    use: [MiniCssExtractPlugin.loader, "css-loader", "postcss-loader"],
  },
  {
    test: /\.(png|jpe?g|gif|svg)$/i,
    type: "asset/inline",
  },
];

module.exports = function uxpConfig(env = {}) {
  const host = {
    name: "uxp-host",
    mode: "production",
    context: root,
    target: "node",
    entry: "./uxp-src/host/main.js",
    externals: {
      photoshop: "commonjs photoshop",
      uxp: "commonjs uxp",
      os: "commonjs os",
      fs: "commonjs fs",
      crypto: "commonjs crypto",
      path: "commonjs path",
    },
    output: {
      path: path.join(root, env.mac ? "uxp-mac" : env.addon ? "uxp-addon" : "uxp"),
      filename: "host.js",
    },
    plugins: [new webpack.DefinePlugin(hostDefinitions(env))],
  };

  const web = {
    name: "uxp-web",
    mode: "production",
    context: root,
    target: "web",
    entry: "./uxp-src/web/entry.js",
    resolve: { extensions: [".js", ".jsx", ".json"] },
    output: {
      path: path.join(root, env.mac ? "uxp-mac/web" : env.addon ? "uxp-addon/web" : "uxp/web"),
      filename: "index.js",
      publicPath: "",
      clean: false,
    },
    module: { rules: commonRules },
    plugins: [
      new MiniCssExtractPlugin({ filename: "index.css" }),
      new HtmlWebpackPlugin({
        template: "./app_src/index.html",
        filename: "index.html",
        inject: "body",
      }),
    ],
  };

  const inPanel = {
    name: "uxp-inpanel",
    mode: "production",
    context: root,
    target: "web",
    entry: "./uxp-src/web/inpanel/entry.js",
    resolve: { extensions: [".js", ".jsx", ".json"] },
    output: {
      path: path.join(root, env.mac ? "uxp-mac/inpanel" : env.addon ? "uxp-addon/inpanel" : "uxp/inpanel"),
      filename: "inpanel.js",
      library: { type: "commonjs2", export: "run" },
      publicPath: "plugin:/inpanel/",
      clean: false,
    },
    module: { rules: commonRules },
    plugins: [new MiniCssExtractPlugin({ filename: "inpanel.css" })],
  };

  return [host, web, inPanel];
};
