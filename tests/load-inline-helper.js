const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");

module.exports = function loadInlineHelper(id, globals = {}) {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = html.match(new RegExp(`<script id="${escapedId}">([\\s\\S]*?)<\\/script>`));
  if (!match) throw new Error(`Could not find inline helper "${id}" in index.html`);

  const module = { exports: {} };
  const dependencies = Object.keys(globals);
  const execute = new Function("module", ...dependencies, match[1]);
  execute(module, ...dependencies.map((dependency) => globals[dependency]));
  return module.exports;
};
