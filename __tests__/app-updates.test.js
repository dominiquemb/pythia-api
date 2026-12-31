const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const request = require("supertest");
const { registerAppUpdateRoutes } = require("../app-updates");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "updates-"));
afterAll(() => fs.rmSync(dir, { recursive: true }));
const app = express();
registerAppUpdateRoutes(app, { dir });
const ask = (platform, version) => request(app).get("/api/app-updates/manifest").set({ "expo-platform": platform, "expo-runtime-version": version });

test("an app version gets its own update and nothing meant for another", async () => {
  fs.mkdirSync(path.join(dir, "manifests"));
  fs.writeFileSync(path.join(dir, "manifests", "ios-1.1.0.json"), '{"id":"a"}');
  const res = await ask("ios", "1.1.0");
  expect(res.status).toBe(200);
  expect(res.headers).toMatchObject({ "expo-protocol-version": "1", "expo-sfv-version": "0", "cache-control": "private, max-age=0" });
  expect(res.headers["content-type"]).toMatch("application/expo+json");
  expect(res.body).toEqual({ id: "a" });
  for (const [p, v] of [["ios", "1.2.0"], ["android", "1.1.0"]]) {
    const none = await ask(p, v);
    expect([none.status, none.headers["expo-protocol-version"]]).toEqual([204, "1"]);
  }
});

test("made-up platforms, versions and paths are refused", async () => {
  for (const [p, v] of [["web", "1.1.0"], ["ios", "../../x"], ["ios", ""]]) expect((await ask(p, v)).status).toBe(400);
  expect((await request(app).get("/api/app-updates/files/%2e%2e/manifests/ios-1.1.0.json")).status).toBe(404);
});

test("the app's code is served as JavaScript and may be kept", async () => {
  fs.mkdirSync(path.join(dir, "files"));
  fs.writeFileSync(path.join(dir, "files", "abc.hbc"), "code");
  const res = await request(app).get("/api/app-updates/files/abc.hbc");
  expect(res.headers["content-type"]).toMatch("application/javascript");
  expect(res.headers["cache-control"]).toMatch("immutable");
});
