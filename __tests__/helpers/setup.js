// Runs before each test file: fakes the database, Supabase login, geocoding and Google auth,
// so the real Express app and the real Swiss Ephemeris can be tested without the network.
process.env.GEOCODING_API_KEY = "test-geocoding-key";
process.env.SUPABASE_SECRET_KEY = "test-supabase-key";
delete process.env.RECALCULATE_CHARTS_ON_STARTUP;

const { fakeDb } = require("./fakeDb");
global.fakeDb = fakeDb;

jest.mock("mariadb", () => {
  const { fakeDb } = require("./fakeDb");
  const connection = () => ({
    query: (sql, params) => fakeDb.query(sql, params),
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {},
    release: () => {}, end: async () => {},
  });
  return {
    createPool: () => ({ getConnection: async () => connection(), query: (sql, params) => fakeDb.query(sql, params) }),
    createConnection: async () => connection(),
  };
});

// A token of the form "test-token-<userId>" signs in as that user; anything else is rejected.
jest.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      getUser: async (token) => {
        const match = /^test-token-(.+)$/.exec(String(token || ""));
        return match ? { data: { user: { id: match[1] } }, error: null } : { data: { user: null }, error: { message: "Invalid token" } };
      },
      admin: { deleteUser: async () => ({ error: null }) },
    },
  }),
}));

// Every place resolves to a fixed spot with a fixed time zone (see helpers/places.js).
jest.mock("axios", () => {
  const { PLACES } = require("./places");
  const placeFor = (url) => {
    const address = decodeURIComponent((/address=([^&]+)/.exec(url) || [])[1] || "");
    return PLACES[address];
  };
  const get = async (url) => {
    if (url.includes("/geocode/")) {
      const place = placeFor(url);
      return { data: place
        ? { status: "OK", results: [{ formatted_address: place.name, geometry: { location: { lat: place.lat, lng: place.lng } } }] }
        : { status: "ZERO_RESULTS", results: [] } };
    }
    if (url.includes("/timezone/")) {
      const [lat, lng] = /location=([-\d.]+),([-\d.]+)/.exec(url).slice(1).map(Number);
      const place = Object.values(PLACES).find((p) => p.lat === lat && p.lng === lng);
      return { data: place ? { status: "OK", timeZoneId: place.timeZoneId } : { status: "ZERO_RESULTS" } };
    }
    throw new Error("Unexpected request in tests: " + url);
  };
  const axios = { get, post: async () => { throw new Error("Unexpected POST in tests"); } };
  axios.default = axios;
  return axios;
});

jest.mock("google-auth-library", () => ({
  GoogleAuth: class { async getClient() { throw new Error("Vertex AI is not available in tests"); } },
}));


// node-fetch is ESM-only; the routes under test don't call it.
jest.mock("node-fetch", () => async (url) => { throw new Error("Unexpected fetch in tests: " + url); });
