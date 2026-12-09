module.exports = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/__tests__/**/*.test.js"],
  setupFiles: ["<rootDir>/__tests__/helpers/setup.js"],
  setupFilesAfterEnv: ["<rootDir>/__tests__/helpers/reset.js"],
  watchman: false,
};
