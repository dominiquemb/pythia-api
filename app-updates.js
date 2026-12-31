// Direct updates for the Pythia phone app (Expo Updates protocol, docs.expo.dev/technical-specs/expo-updates-1).
// scripts/publish-update.mjs in the app's repository uploads them. Each update is for one app version only,
// because an update can't change the native parts that version was built with.
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const express = require("express");

function registerAppUpdateRoutes(app, { dir = process.env.APP_UPDATES_DIR || path.join(os.homedir(), "pythia-app-updates") } = {}) {
  app.get("/api/app-updates/manifest", async (req, res) => {
    const platform = req.get("expo-platform"), version = req.get("expo-runtime-version") || "";
    if (!["ios", "android"].includes(platform) || !/^\d{1,4}(\.\d{1,4}){0,3}$/.test(version)) return res.status(400).json({ error: "Unknown app version" });
    res.set({ "expo-protocol-version": "1", "expo-sfv-version": "0", "cache-control": "private, max-age=0" });
    try {
      const manifest = await fs.readFile(path.join(dir, "manifests", `${platform}-${version}.json`));
      res.type("application/expo+json").send(manifest);
    } catch (e) {
      if (e.code === "ENOENT") return res.status(204).end(); // no update: the app keeps what it has
      console.error("App update failed:", e.message);
      res.status(500).json({ error: "Could not read the update" });
    }
  });
  // Files are named after their contents, so they never change.
  app.use("/api/app-updates/files", express.static(path.join(dir, "files"), {
    immutable: true, maxAge: "1y", index: false, redirect: false,
    setHeaders: (res, file) => { if (file.endsWith(".hbc")) res.type("application/javascript"); },
  }));
}

module.exports = { registerAppUpdateRoutes };
