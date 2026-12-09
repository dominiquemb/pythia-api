beforeEach(() => {
  global.fakeDb.reset();
  // The app prints every chart it calculates; keep test output readable.
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());
