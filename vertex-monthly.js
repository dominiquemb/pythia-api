// Monthly AI cost totals. On our server they are shared with another app, so the shared copy is used if it exists;
// everywhere else the copy in vertex-cost/ keeps its own totals.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const shared = path.join(os.homedir(), ".local/share/vertex-usage/monthly.js");
module.exports = require(fs.existsSync(shared) ? shared : "./vertex-cost/monthly.js");
