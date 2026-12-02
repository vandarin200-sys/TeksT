const path = require("path");
const webpack = require("webpack");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const MergeIntoSingleFilePlugin = require("webpack-merge-and-include-globally");
const root = __dirname;

const hostFiles = [
  '/app_src/lib/jam/jamJSON.jsxinc',
  '/app_src/lib/jam/jamUtils.jsxinc',
  '/app_src/lib/jam/jamHelpers.jsxinc',
  '/app_src/lib/jam/jamText.jsxinc',
  '/app_src/lib/jam/jamStyles.jsxinc',
  '/app_src/lib/jam/jamEngine.jsxinc',
  '/app_src/lib/jam/jamActions.jsxinc',
  '/app_src/host.js',
];

const panel = (modern) => ({
  name: modern ? "modern" : "legacy",
  mode: "production",
  context: root,
  entry: {
    index: "./app_src/index.jsx",
  },
  output: {
    path: path.join(root, "app"),
    filename: modern ? "modern/index.js" : "legacy/index.js",
    publicPath: "",
  },
  resolve: { extensions: [".js", ".jsx", ".json"] },
  module: {
    rules: [
      {
        test: /\.jsx?$/,
        exclude: /node_modules/,
        use: {
          loader: "babel-loader",
          options: {
            presets: ["@babel/preset-env", "@babel/preset-react"],
          },
        },
      },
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
    ],
  },
  plugins: [
    new MiniCssExtractPlugin({
      filename: modern ? "modern/index.css" : "legacy/index.css",
    }),
    new webpack.DefinePlugin({
      TYPER_MODERN_CEP: JSON.stringify(modern),
    }),
  ],
});

module.exports = [
  panel(true),
  panel(false),
  {
    name: "cep-host",
    mode: "production",
    context: root,
    plugins: [
      new MergeIntoSingleFilePlugin({
        files: {
          "host.jsx": hostFiles.map((file) => path.join(root, file)),
        },
        transform: {
          "host.jsx": (code) => code,
        },
      }),
    ],
  },
];

