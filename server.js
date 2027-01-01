// 1. Import necessary packages
const express = require("express");
const cors = require("cors");
const fetch = require("node-fetch"); // Use node-fetch for making requests in Node.js
const axios = require("axios");
const mariadb = require("mariadb"); // Import the MariaDB package
const sweph = require("swisseph"); // Import Swiss Ephemeris for astrological calculations
const { DateTime } = require("luxon");
const cityTimezones = require("city-timezones");
const { createClient } = require("@supabase/supabase-js");
const { generateWithRetry } = require("./vertex-generation");
const { releasingForUser } = require("./plus");
const { takeChat, registerChatLimitRoutes } = require("./chat-limit");
const { registerPlusRoutes, cancelStripeFor, keepRawBody } = require("./plus-stripe");
const { registerApplePlusRoutes } = require("./plus-apple");
const { registerAppUpdateRoutes } = require("./app-updates");
const { addProgressedCharts } = require("./progressed-charts");
const { trackVertexRequest } = require("./vertex-usage");
const { registerSynastryRoutes, deletePhotoByUrl, revokeShares } = require("./synastry");
const { registerMeetRoutes } = require("./meet");
const { registerReleasingRoutes } = require("./releasing-report");
const { registerHoroscopeRoutes } = require("./horoscope-report");
const { registerHoroscopeCalendarRoutes } = require("./horoscope-calendar");
const { registerMonthlyHoroscopeRoutes } = require("./monthly-horoscope");
const { registerSharePreview } = require("./share-preview");
const path = require("path");
const { GoogleAuth } = require("google-auth-library");

const supabaseUrl = "https://dldezknthsmgskwvhqtk.supabase.co";
const supabase = createClient(supabaseUrl, process.env.SUPABASE_SECRET_KEY);

// Vertex AI (Gemini) — used instead of the key-based Generative Language API
// because that API rejects requests from datacenter/hosting-provider IPs with
// "User location is not supported for the API use." Vertex AI uses per-project
// service-account auth instead and isn't subject to that consumer IP gate.
const VERTEX_PROJECT_ID = process.env.VERTEX_PROJECT_ID || "frontify-poc-1";
const VERTEX_LOCATION = process.env.VERTEX_LOCATION || "us-central1";
const VERTEX_MODEL = "gemini-2.5-pro";
const vertexAuth = new GoogleAuth({
  keyFile: path.join(__dirname, "keys", "service-account-key.json"),
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});
let cachedVertexClient = null;
async function getVertexClient() {
  if (!cachedVertexClient) {
    cachedVertexClient = await vertexAuth.getClient();
  }
  return cachedVertexClient;
}
function getVertexGenerateContentUrl() {
  return `https://${VERTEX_LOCATION}-aiplatform.googleapis.com/v1/projects/${VERTEX_PROJECT_ID}/locations/${VERTEX_LOCATION}/publishers/google/models/${VERTEX_MODEL}:generateContent`;
}

// 2. Initialize the Express app
const app = express();
const PORT = process.env.PORT || 3002; // Use a port from .env or default to 3002
const REQUEST_BODY_LIMIT = process.env.REQUEST_BODY_LIMIT || "25mb";
const DAILY_QUERY_LIMIT = Number(process.env.DAILY_QUERY_LIMIT || 60);

// 3. Middleware setup
app.use(cors()); // Enable Cross-Origin Resource Sharing for your React app
app.use(trackVertexRequest);
app.use(express.json({ limit: REQUEST_BODY_LIMIT, verify: keepRawBody })); // Parse larger JSON payloads for chart/chat requests
app.use(express.urlencoded({ extended: true, limit: REQUEST_BODY_LIMIT }));

// 4. MariaDB Connection Pool
// Use the connection details provided to connect to your database.
// 4. MariaDB Connection Pool (Using Environment Variables)
const pool = mariadb.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  connectionLimit: 5,
  supportBigNumbers: true,
  insertIdAsNumber: true,
});

// --- Helper Functions ---

function normalizeAttachedFiles({ files, imageData } = {}) {
  const candidates =
    Array.isArray(files) && files.length
      ? files
      : imageData?.data && imageData?.mimeType
        ? [imageData]
        : [];

  return candidates
    .map((file) => ({
      mimeType: file?.mimeType || file?.mime_type,
      data: file?.data,
    }))
    .filter(
      (file) =>
        typeof file.mimeType === "string" &&
        typeof file.data === "string" &&
        file.mimeType.trim() &&
        file.data.trim()
    );
}

function getMessageTextForModel(message, attachedFiles) {
  const trimmedMessage = typeof message === "string" ? message.trim() : "";
  if (trimmedMessage) return trimmedMessage;
  return attachedFiles.length ? "Please analyze the attached image." : "";
}

// A helper function to log key chart placements in a readable format
function logChartSummary(chart, title = "Chart Summary") {
  if (!chart) {
    console.log(`-- ${title}: Invalid chart data provided --`);
    return;
  }

  console.log(`\n--- ${title} ---`);

  // Log Angles (Ascendant & MC) if the chart has houses
  if (chart.houses && chart.houses.ascendant) {
    const asc = getZodiacSign(chart.houses.ascendant);
    const mc = getZodiacSign(chart.houses.mc);
    console.log(`Ascendant: ${asc.degrees.toFixed(2)}° ${asc.sign}`);
    console.log(`MC:        ${mc.degrees.toFixed(2)}° ${mc.sign}`);
    console.log(`---------------------------------`);
  }

  // Log all planets and bodies from the positions object
  if (chart.positions) {
    const planetNames = Object.keys(chart.positions);
    // Find the longest name for clean padding
    const longestName = Math.max(...planetNames.map((name) => name.length));

    for (const planetName of planetNames) {
      const planetData = chart.positions[planetName];
      if (
        !planetData ||
        typeof planetData.sign_degrees !== "number" ||
        !planetData.sign
      )
        continue;

      const paddedName = planetName.padEnd(longestName, " ");
      const degrees = planetData.sign_degrees.toFixed(2).padStart(5, " ");
      const sign = planetData.sign.padEnd(11, " ");

      // Only show house if it exists on the object
      const house = planetData.house
        ? `(H${String(planetData.house).padStart(2, " ")})`
        : "";

      console.log(`${paddedName}: ${degrees}° ${sign} ${house}`);
    }
  }

  console.log(`---------------------------------\n`);
}

/**
 * Determines the zodiac sign and degree within that sign from a celestial longitude.
 * @param {number} longitude - The celestial longitude in degrees (0-360).
 * @returns {{sign: string, degrees: number}} - The zodiac sign and the degree within it.
 */
const getZodiacSign = (longitude) => {
  const signs = [
    "Aries",
    "Taurus",
    "Gemini",
    "Cancer",
    "Leo",
    "Virgo",
    "Libra",
    "Scorpio",
    "Sagittarius",
    "Capricorn",
    "Aquarius",
    "Pisces",
  ];
  const signIndex = Math.floor(longitude / 30);
  const degreesInSign = longitude % 30;
  return {
    sign: signs[signIndex],
    degrees: degreesInSign,
  };
};

/**
 * Determines the house placement of a celestial body.
 * @param {number} longitude - The celestial longitude of the planet.
 * @param {Array<number>} houseCusps - An array of 12 house cusp longitudes.
 * @returns {number | null} - The house number (1-12) or null if not found.
 */
const getHousePlacement = (longitude, houseCusps) => {
  if (!houseCusps || houseCusps.length < 12) return null;
  for (let i = 0; i < 12; i++) {
    const cusp1 = houseCusps[i];
    const cusp2 = houseCusps[(i + 1) % 12]; // Next cusp, wraps around from 12 to 1
    if (cusp1 > cusp2) {
      // Handle the case where the house crosses the 0° Aries point
      if (longitude >= cusp1 || longitude < cusp2) return i + 1;
    } else {
      if (longitude >= cusp1 && longitude < cusp2) return i + 1;
    }
  }
  return null;
};

/**
 * Main helper function to perform all astrological calculations.
 * @param {number} year - The year of the event.
 * @param {number} month - The month of the event.
 * @param {number} day - The day of the event.
 * @param {string} time - The time of the event (e.g., "14:30").
 * @param {string} location - The location of the event.
 * @returns {Promise<object>} - A promise that resolves to the complete chart data object.
 * @throws {Error} - Throws an error if any part of the calculation fails.
 */
async function calculateChart(
  year,
  month,
  day,
  time,
  location,
  includeHouses = true, // ✅ New optional parameter
  houseSystem = "P" // Default house system
) {
  // --- 1. Geocoding and Timezone Conversion ---
  // This step is still needed to convert the local time to the correct Universal Time (UT),
  // as the timezone is derived from the location.
  const geocodingApiKey = process.env.GEOCODING_API_KEY;
  if (!geocodingApiKey) {
    throw new Error("GEOCODING_API_KEY not found on the server.");
  }

  const geocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
    location
  )}&key=${geocodingApiKey}`;
  const geocodeResponse = await axios.get(geocodeUrl);
  const geoData = geocodeResponse.data;

  if (geoData.status !== "OK" || !geoData.results[0]) {
    throw new Error("Could not geocode the provided location.");
  }

  const { lat, lng } = geoData.results[0].geometry.location;
  const formattedLocation = geoData.results[0].formatted_address;

  const isoString = `${year}-${String(month).padStart(2, "0")}-${String(
    day
  ).padStart(2, "0")}T${time}`;
  const localTime = DateTime.fromISO(isoString);

  const timezoneUrl = `https://maps.googleapis.com/maps/api/timezone/json?location=${lat},${lng}&timestamp=${localTime.toSeconds()}&key=${geocodingApiKey}`;
  const timezoneResponse = await axios.get(timezoneUrl);
  const tzData = timezoneResponse.data;

  if (tzData.status !== "OK") {
    throw new Error("Could not determine the timezone for the location.");
  }

  const utcTime = DateTime.fromISO(isoString, {
    zone: tzData.timeZoneId,
  }).toUTC();
  if (!utcTime.isValid) {
    throw new Error(`Invalid date or time provided: ${utcTime.invalidReason}`);
  }

  return chartAt(
    utcTime,
    { location: formattedLocation, latitude: lat, longitude: lng },
    { year, month, day, time, location, ...(includeHouses ? { houseSystem } : {}) },
    includeHouses,
    houseSystem
  );
}

/**
 * Calculates the chart for an exact moment. No geocoding or time zone lookup, so use this
 * when the moment is already known in UTC (progressed charts).
 * @param {DateTime} utcTime - The moment, in UTC.
 * @param {{location: string, latitude: number, longitude: number}} place
 * @param {object | null} inputs - What the user typed, kept in meta.inputs.
 */
function chartAt(utcTime, place, inputs, includeHouses, houseSystem = "P") {
  const { latitude: lat, longitude: lng } = place;

  // --- 2. Astrological Calculations using Swiss Ephemeris ---
  sweph.swe_set_ephe_path(__dirname + "/ephe");

  const julianDayUT = sweph.swe_julday(
    utcTime.year,
    utcTime.month,
    utcTime.day,
    utcTime.hour + utcTime.minute / 60 + utcTime.second / 3600,
    sweph.SE_GREG_CAL
  );

  const chartData = {
    meta: {
      date: utcTime.toFormat("yyyy-MM-dd HH:mm:ss 'UTC'"),
      ...place,
      ...(inputs ? { inputs } : {}),
    },
    positions: {},
    houses: null, // Default to null
    aspects: [],
  };

  // --- 3. House Calculation (Now Conditional) ---
  if (includeHouses) {
    const housesResult = sweph.swe_houses(julianDayUT, lat, lng, houseSystem);
    if (housesResult.error) {
      throw new Error(`House calculation failed: ${housesResult.error}`);
    }
    chartData.houses = {
      system: houseSystem,
      ascendant: housesResult.ascendant,
      mc: housesResult.mc,
      cusps: housesResult.house.slice(0, 12),
    };
  }

  // --- 4. Planet Calculation ---
  const planets = {
    Sun: sweph.SE_SUN,
    Moon: sweph.SE_MOON,
    Mercury: sweph.SE_MERCURY,
    Venus: sweph.SE_VENUS,
    Mars: sweph.SE_MARS,
    Jupiter: sweph.SE_JUPITER,
    Saturn: sweph.SE_SATURN,
    Uranus: sweph.SE_URANUS,
    Neptune: sweph.SE_NEPTUNE,
    Pluto: sweph.SE_PLUTO,
    "North Node": sweph.SE_TRUE_NODE,
    Chiron: sweph.SE_CHIRON,
  };

  for (const [name, id] of Object.entries(planets)) {
    const result = sweph.swe_calc_ut(
      julianDayUT,
      id,
      sweph.SEFLG_SPEED | sweph.SEFLG_JPLEPH
    );
    if (result.error) {
      console.warn(`Swiss Ephemeris warning for ${name}:`, result.error);
      continue;
    }
    const signInfo = getZodiacSign(result.longitude);

    // Build the position data object
    const positionData = {
      longitude: result.longitude,
      latitude: result.latitude,
      speed: result.speed,
      sign: signInfo.sign,
      sign_degrees: signInfo.degrees,
    };

    // ✅ Conditionally add house placement
    if (includeHouses && chartData.houses) {
      positionData.house = getHousePlacement(
        result.longitude,
        chartData.houses.cusps
      );
    }

    chartData.positions[name] = positionData;
  }

  // --- 5. Aspect Calculation (Unaffected by houses) ---
  const aspectTypes = {
    conjunction: { angle: 0, orb: 8, color: "#4a4a4a" },
    opposition: { angle: 180, orb: 8, color: "#ff4d4d" },
    trine: { angle: 120, orb: 8, color: "#2b8a3e" },
    square: { angle: 90, orb: 8, color: "#e03131" },
    sextile: { angle: 60, orb: 6, color: "#1c7ed6" },
    quincunx: { angle: 150, orb: 3, color: "#f08c00" },
  };

  const planetNames = Object.keys(chartData.positions);
  for (let i = 0; i < planetNames.length; i++) {
    for (let j = i + 1; j < planetNames.length; j++) {
      const p1 = chartData.positions[planetNames[i]];
      const p2 = chartData.positions[planetNames[j]];
      if (!p1 || !p2) continue;
      let angle = Math.abs(p1.longitude - p2.longitude);
      if (angle > 180) angle = 360 - angle;
      for (const aspectName in aspectTypes) {
        const aspect = aspectTypes[aspectName];
        if (Math.abs(angle - aspect.angle) <= aspect.orb) {
          chartData.aspects.push({
            planet1: planetNames[i],
            planet2: planetNames[j],
            aspect: aspectName,
            orb: Math.abs(angle - aspect.angle),
            color: aspect.color,
          });
          break;
        }
      }
    }
  }

  // --- 6. Cleanup ---
  sweph.swe_close();

  return chartData;
}

const TRANSIT_RANGE_PLANETS = {
  Su: null, Mo: null, Me: null, Ve: null, Ma: null,
  Ju: null, Sa: null, Ur: null, Ne: null, Pl: null, NN: null, Ch: null,
};
const SIGN_ABBR = ["Ari","Tau","Gem","Can","Leo","Vir","Lib","Sco","Sag","Cap","Aqu","Pis"];

/**
 * Lazy-initialize planet IDs once sweph is available.
 */
function getTransitPlanets() {
  return {
    Su: sweph.SE_SUN, Mo: sweph.SE_MOON, Me: sweph.SE_MERCURY,
    Ve: sweph.SE_VENUS, Ma: sweph.SE_MARS, Ju: sweph.SE_JUPITER,
    Sa: sweph.SE_SATURN, Ur: sweph.SE_URANUS, Ne: sweph.SE_NEPTUNE,
    Pl: sweph.SE_PLUTO, NN: sweph.SE_TRUE_NODE, Ch: sweph.SE_CHIRON,
  };
}

/**
 * Calculates planetary positions for a slice of a date range (at noon UT).
 * Returns a compact table string suitable for AI context.
 * Supports pagination via offset/limit so very long ranges can be fetched in chunks.
 *
 * @param {string} startISO - Range start date (e.g. "2026-01-01")
 * @param {string} endISO - Range end date (e.g. "2030-12-31")
 * @param {number} [offset=0] - Number of days to skip from the start
 * @param {number} [limit=null] - Max days to return (null = all remaining)
 * @returns {{ table: string, totalDays: number, returnedDays: number, hasMore: boolean }}
 */
function calculateTransitRange(startISO, endISO, offset = 0, limit = null) {
  sweph.swe_set_ephe_path(__dirname + "/ephe");

  const planets = getTransitPlanets();

  const start = DateTime.fromISO(startISO, { zone: "utc" }).startOf("day");
  const end = DateTime.fromISO(endISO, { zone: "utc" }).startOf("day");

  if (!start.isValid || !end.isValid) {
    throw new Error("Invalid transit range dates");
  }
  if (end < start) {
    throw new Error("End date must be on or after start date");
  }

  const totalDays = Math.round(end.diff(start, "days").days) + 1;
  const safeOffset = Math.max(0, Math.min(offset, totalDays));
  const remaining = totalDays - safeOffset;
  const daysToReturn = limit !== null ? Math.min(limit, remaining) : remaining;

  const header = `Date | ${Object.keys(planets).join(" | ")}`;
  const rows = [header];

  for (let i = 0; i < daysToReturn; i++) {
    const date = start.plus({ days: safeOffset + i });
    const jd = sweph.swe_julday(date.year, date.month, date.day, 12.0, sweph.SE_GREG_CAL);

    const cols = [date.toFormat("yyyy-MM-dd")];
    for (const [, id] of Object.entries(planets)) {
      const result = sweph.swe_calc_ut(jd, id, sweph.SEFLG_SPEED | sweph.SEFLG_JPLEPH);
      if (result.error) {
        cols.push("?");
        continue;
      }
      const signIdx = Math.floor(result.longitude / 30);
      const deg = (result.longitude % 30).toFixed(1);
      const retro = result.speed < 0 ? "R" : "";
      cols.push(`${deg}°${SIGN_ABBR[signIdx]}${retro}`);
    }
    rows.push(cols.join(" | "));
  }

  sweph.swe_close();

  return {
    table: rows.join("\n"),
    totalDays,
    returnedDays: daysToReturn,
    offset: safeOffset,
    hasMore: safeOffset + daysToReturn < totalDays,
  };
}

async function recalculateAllChartsOnStartup() {
  console.log("🚀 Starting recalculation of all saved astro charts...");
  let conn;
  try {
    conn = await pool.getConnection();

    const queryResult = await conn.query(
      "SELECT event_id, event_data FROM astro_event_data"
    );

    let events = [];
    if (queryResult) {
      if (Array.isArray(queryResult)) {
        events = queryResult;
      } else if (typeof queryResult === "object" && queryResult !== null) {
        events = [queryResult];
      }
    }

    if (events.length === 0) {
      console.log("No saved charts to recalculate. Startup complete.");
      if (conn) conn.release();
      return;
    }

    console.log(`Found ${events.length} charts to process.`);

    for (const event of events) {
      try {
        const eventId = event.event_id;
        let data;
        if (typeof event.event_data === "string") {
          data = JSON.parse(event.event_data);
        } else {
          data = event.event_data;
        }

        let inputs;
        if (data.meta && data.meta.inputs) {
          inputs = data.meta.inputs;
        } else if (data.meta && data.meta.date && data.meta.location) {
          console.log(
            `Event ID ${eventId} is old format, reconstructing inputs...`
          );

          const dateString = data.meta.date.replace(" UTC", "");
          const utcDate = DateTime.fromSQL(dateString, { zone: "utc" });

          if (utcDate.isValid) {
            inputs = {
              year: utcDate.year,
              month: utcDate.month,
              day: utcDate.day,
              time: utcDate.toFormat("HH:mm:ss"),
              location: data.meta.location,
            };

            // ✅ ADD THIS LOGGING to verify the reconstructed inputs
            console.log(`---> Reconstructed for Event ${eventId}:`, inputs);
          }
        }

        if (
          !inputs ||
          !inputs.year ||
          !inputs.month ||
          !inputs.day ||
          !inputs.time ||
          !inputs.location
        ) {
          console.warn(
            `Skipping event ID ${eventId}: Missing or invalid input data even after fallback.`
          );
          continue;
        }

        console.log(`Recalculating chart for event ID: ${eventId}...`);

        // Keep the chart's own house system (Placidus, Whole Sign, ...) and birth time.
        const recalculatedChartData = await calculateChart(
          inputs.year,
          inputs.month,
          inputs.day,
          inputs.time,
          inputs.location,
          true,
          inputs.houseSystem || data.houses?.system || "P"
        );

        const updateQuery =
          "UPDATE astro_event_data SET event_data = ? WHERE event_id = ?";
        await conn.query(updateQuery, [
          JSON.stringify(recalculatedChartData),
          eventId,
        ]);

        console.log(
          `✅ Successfully recalculated chart for event ID: ${eventId}`
        );
      } catch (recalcError) {
        console.error(
          `❌ Failed to recalculate chart for event ID ${event.event_id}:`,
          recalcError.message
        );
      }
    }

    console.log("✨ Chart recalculation process finished successfully.");
  } catch (err) {
    console.error(
      "A critical error occurred during the chart recalculation process:",
      err.message
    );
  } finally {
    if (conn) conn.release();
  }
}

app.put("/api/astro-event/:eventId", async (req, res) => {
  const { authorization } = req.headers;
  const { eventId } = req.params;
  const updatedFields = req.body;

  let conn;
  if (!authorization) {
    return res.status(400).json({
      response:
        "Missing JWT token in Authorization header. Please provide a valid JWT token",
    });
  }

  try {
    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({
        response: "Invalid JWT token",
      });
    }

    if (verified.data.user.id !== updatedFields.userId) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You can only update your own events.",
      });
    }

    if (!eventId || isNaN(parseInt(eventId))) {
      return res
        .status(400)
        .json({ error: "A valid eventId must be provided." });
    }

    conn = await pool.getConnection();

    const queryResult = await conn.query(
      "SELECT event_data, label FROM astro_event_data WHERE user_id = ? AND event_id = ?",
      [updatedFields.userId, eventId]
    );

    const rows = queryResult
      ? Array.isArray(queryResult)
        ? queryResult
        : [queryResult]
      : [];

    if (rows.length === 0) {
      return res
        .status(404)
        .json({ error: `Event with ID ${eventId} not found for this user.` });
    }

    const existingEvent = rows[0];

    // ✅ CORRECTED: Check if event_data is a string before attempting to parse it.
    const existingData =
      typeof existingEvent.event_data === "string"
        ? JSON.parse(existingEvent.event_data)
        : existingEvent.event_data;

    const existingLabel = existingEvent.label;

    const newInputs = { ...existingData.meta.inputs, ...updatedFields };
    const newLabel = updatedFields.label || existingLabel;

    const { year, month, day, time, location } = newInputs;
    // The 6th argument is "include houses"; the system comes 7th. Keep the saved system unless a new one is sent.
    const houseSystem = updatedFields.houseSystem || existingData.meta?.inputs?.houseSystem || existingData.houses?.system || "P";
    if (!year || !month || !day || !time || !location) {
      return res.status(400).json({
        error: "Update would result in missing date, time, or location.",
      });
    }
    const recalculatedChartData = await calculateChart(
      year,
      month,
      day,
      time,
      location,
      true,
      houseSystem
    );

    const updateQuery = `
      UPDATE astro_event_data 
      SET label = ?, event_data = ? 
      WHERE event_id = ?;
    `;
    await conn.query(updateQuery, [
      newLabel,
      JSON.stringify(recalculatedChartData),
      eventId,
    ]);

    recalculatedChartData.event_id = parseInt(eventId);
    logChartSummary(
      recalculatedChartData,
      `Updated Chart Sent for "${newLabel}"`
    );
    res.status(200).json(recalculatedChartData);
  } catch (err) {
    console.error(`PUT /api/astro-event Error:`, err.message);
    res.status(500).json({
      error: "An error occurred while updating the event.",
      details: err.message,
    });
  } finally {
    if (conn) conn.release();
  }
});

app.delete("/api/astro-event/:eventId", async (req, res) => {
  const { authorization } = req.headers;
  const { eventId } = req.params;

  let conn;
  if (!authorization) {
    return res.status(400).json({
      response:
        "Missing JWT token in Authorization header. Please provide a valid JWT token",
    });
  }

  const verified = await supabase.auth.getUser(authorization);
  if (!verified?.data?.user) {
    return res.status(400).json({
      response: "Invalid JWT token",
    });
  }

  const userId = verified.data.user.id;
  try {
    // --- Validation ---
    if (!eventId || isNaN(parseInt(eventId))) {
      return res
        .status(400)
        .json({ error: "A valid eventId must be provided in the URL." });
    }

    // --- Database Deletion ---
    conn = await pool.getConnection();
    const deleteQuery = `
      DELETE FROM astro_event_data 
      WHERE event_id = ? AND user_id = ?;
    `;
    const photoRows = await conn.query(
      "SELECT photo_url FROM astro_event_data WHERE event_id = ? AND user_id = ?",
      [eventId, userId]
    );
    const result = await conn.query(deleteQuery, [eventId, userId]);
    if (photoRows[0]?.photo_url) await deletePhotoByUrl(getVertexClient, photoRows[0].photo_url);
    // A deleted chart can no longer be this user's profile chart.
    await conn.query(
      "UPDATE user_profiles SET chart_event_id = NULL, is_public = 0 WHERE user_id = ? AND chart_event_id = ?",
      [userId, eventId]
    );
    // Public links can no longer show this chart.
    if (result.affectedRows) await revokeShares(conn, `event:${Number(eventId)}`, userId);

    // Check if a row was deleted
    if (result.affectedRows === 0) {
      return res
        .status(404)
        .json({ error: `Event with ID ${eventId} not found.` });
    }

    // --- Send Success Response ---
    res
      .status(200)
      .json({ message: `Event with ID ${eventId} was deleted successfully.` });
  } catch (err) {
    console.error("Delete Event Error:", err.message);
    res.status(500).json({
      error: "An error occurred while deleting the event.",
      details: err.message,
    });
  } finally {
    if (conn) conn.release();
  }
});

app.get("/api/events/:userId", async (req, res) => {
  const { authorization } = req.headers;
  const { userId } = req.params;

  let conn;
  if (!authorization) {
    return res.status(400).json({
      response:
        "Missing JWT token in Authorization header. Please provide a valid JWT token",
    });
  }

  try {
    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({
        response: "Invalid JWT token",
      });
    }

    if (verified.data.user.id !== userId) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You can only request your own data.",
      });
    }

    if (!userId) {
      return res
        .status(400)
        .json({ error: "User ID is required in the URL path." });
    }

    conn = await pool.getConnection();
    const query =
      "SELECT * FROM astro_event_data WHERE user_id = ? ORDER BY created_at DESC";
    const rows = await conn.query(query, [userId]);

    const events = rows.map((row) => {
      let parsedData;
      if (typeof row.event_data === "string") {
        try {
          parsedData = JSON.parse(row.event_data);
        } catch (e) {
          console.error(
            `Failed to parse event_data for event_id ${row.event_id}:`,
            e
          );
          parsedData = {
            error: "Failed to parse malformed JSON data from database.",
          };
        }
      } else {
        parsedData = row.event_data;
      }

      return {
        ...row,
        event_data: parsedData,
      };
    });

    // ✅ ADDED: Human-readable log for each event being sent to the client.
    console.log(`\n--- Sending ${events.length} Event(s) to Client ---`);
    events.forEach((event) => {
      logChartSummary(event.event_data, `Chart for "${event.label}"`);
    });
    console.log(`-------------------------------------\n`);

    res.json(events);
  } catch (err) {
    console.error("Fetch Events Error:", err.message);
    res.status(500).json({
      error: "An error occurred while fetching event data.",
      details: err.message,
    });
  } finally {
    if (conn) conn.release();
  }
});

app.post("/api/natal-chart", async (req, res) => {
  const { authorization } = req.headers;
  const { userId, label, year, month, day, time, location } = req.body;

  let conn;
  if (!authorization) {
    return res.status(400).json({
      response:
        "Missing JWT token in Authorization header. Please provide a valid JWT token",
    });
  }

  try {
    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({
        response: "Invalid JWT token",
      });
    }

    // ✅ CORRECTED: Security check now correctly compares the verified token's user ID
    // with the userId sent in the request body.
    if (verified.data.user.id !== userId) {
      return res.status(403).json({
        success: false,
        message:
          "Forbidden: You can only create events for your own user account.",
      });
    }

    if (!userId || !label || !year || !month || !day || !time || !location) {
      return res.status(400).json({ error: "Missing required fields." });
    }

    // Use the reusable helper to get all chart data
    const chartData = await calculateChart(year, month, day, time, location, true, req.body.houseSystem || "P");

    // ✅ ADDED: Human-readable log of the created chart
    logChartSummary(chartData, `Natal Chart Created for "${label}"`);

    // --- Save to Database ---
    conn = await pool.getConnection();
    const insertQuery = `
      INSERT INTO astro_event_data (user_id, label, event_data) 
      VALUES (?, ?, ?);
    `;
    const eventDataString = JSON.stringify(chartData);
    const dbResult = await conn.query(insertQuery, [
      userId,
      label,
      eventDataString,
    ]);
    chartData.event_id = Number(dbResult.insertId);

    res.status(201).json(chartData);
  } catch (err) {
    console.error("POST /api/natal-chart Error:", err.message);
    res.status(500).json({
      error: "An error occurred while creating the natal chart.",
      details: err.message,
    });
  } finally {
    if (conn) conn.release();
  }
});

app.post("/api/query", async (req, res) => {
  const { authorization } = req.headers;
  const {
    userId,
    chartData,
    userQuestion,
    userMessage,
    transitTimestamp,
    progressed,
    progressedEventIds,
    progressedTimezones,
    houseSystem = "P",
    imageData,
    files,
  } = req.body;

  const attachedFiles = normalizeAttachedFiles({ files, imageData });
  const requestQuestion =
    typeof userQuestion === "string" && userQuestion.trim()
      ? userQuestion
      : userMessage;
  const modelQuestion = getMessageTextForModel(requestQuestion, attachedFiles);

  let conn;
  let chat;

  if (!authorization) {
    return res.status(400).json({
      response:
        "Missing JWT token in Authorization header. Please provide a valid JWT token",
    });
  }

  try {
    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ response: "Invalid JWT token" });
    }

    if (verified.data.user.id !== userId) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You can only request your own data.",
      });
    }

    console.log(`User ${userId} made a query: ${modelQuestion}`);

    if (!userId || !chartData || !modelQuestion) {
      return res.status(400).json({
        error: "Missing userId, chartData, or userQuestion/files in the request.",
      });
    }

    let finalChartDataString = chartData;
    let additionalContext = "";

    if (
      progressed === true &&
      Array.isArray(progressedEventIds) &&
      progressedEventIds.length > 0
    ) {
      try {
        let charts = JSON.parse(chartData);
        if (!Array.isArray(charts)) charts = [charts];
        additionalContext += addProgressedCharts(charts, progressedEventIds, chartAt);
        finalChartDataString = JSON.stringify(charts, null, 2);
      } catch (e) {
        console.error("Error processing progressed charts:", e.message);
      }
    }

    if (transitTimestamp) {
      try {
        const transitDate = DateTime.fromISO(transitTimestamp, {
          setZone: true,
        });
        if (transitDate.isValid) {
          // ✅ CORRECTED: Use cityTimezones.cityMapping.find()
          const cityData = cityTimezones.cityMapping.find(
            (c) => c.timezone === transitDate.zoneName
          );
          const transitLocation = cityData
            ? `${cityData.city}, ${cityData.country}`
            : "Greenwich, UK";

          const transitChart = await calculateChart(
            transitDate.year,
            transitDate.month,
            transitDate.day,
            transitDate.toFormat("HH:mm:ss"),
            transitLocation,
            false,
            houseSystem
          );
          logChartSummary(
            transitChart,
            `Transit Chart for ${transitDate.toFormat("yyyy-MM-dd")}`
          );
          additionalContext += `\n\n**Transit Chart for ${transitDate.toFormat(
            "yyyy-MM-dd HH:mm"
          )}:**\n---\n${JSON.stringify(transitChart, null, 2)}\n---`;
        }
      } catch (e) {
        console.error("Error processing transit chart:", e.message);
      }
    }

    conn = await pool.getConnection();
    const checkQuery = `SELECT queries_today, last_query_timestamp FROM user_query_stats WHERE user_id = ?`;
    const queryResult = await conn.query(checkQuery, [userId]);
    const userStats = queryResult
      ? Array.isArray(queryResult)
        ? queryResult
        : [queryResult]
      : [];

    if (userStats.length > 0) {
      const today = new Date().toDateString();
      const lastQueryDay = new Date(
        userStats[0].last_query_timestamp
      ).toDateString();
      if (today === lastQueryDay && userStats[0].queries_today >= DAILY_QUERY_LIMIT) {
        if (conn) conn.release();
        return res
          .status(429)
          .json({ error: `Query limit of ${DAILY_QUERY_LIMIT} per day reached.` });
      }
    }

    // Real zodiacal releasing dates for Plus members, only when the question is about releasing
    const zrContext = await releasingForUser(conn, userId, chartData, modelQuestion);

    const prompt = `
      You are an expert astrologer with deep knowledge of various astrological techniques including natal charts, synastry, composite charts, progressed charts, astrocartography, and zodiacal releasing.
      Analyze the following astrological data and answer the user's question based on it. Provide a thoughtful, detailed, and insightful interpretation without unnecessary flattery.
      **Astrological Data:**
      ---
      ${finalChartDataString}
      ---
      ${additionalContext}
      ${zrContext}
      **User's Question:**
      ${modelQuestion}
      **Your Interpretation:**
    `;

    const parts = [{ text: prompt }];
    for (const f of attachedFiles) {
      if (f?.data && f?.mimeType) {
        parts.push({ inlineData: { mimeType: f.mimeType, data: f.data } });
      }
    }
    chat = await takeChat(conn, userId);
    if (!chat.ok) return res.status(429).json({ error: chat.message, limitReached: true, chats: chat.status });

    const vertexClient = await getVertexClient();
    const geminiResponse = await generateWithRetry(vertexClient, getVertexGenerateContentUrl(), {
      contents: [{ role: "user", parts }],
      generationConfig: { maxOutputTokens: 4096, thinkingConfig: { thinkingBudget: 512 } },
    });

    const data = geminiResponse.data;
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!text) {
      await chat.refund();
      return res
        .status(500)
        .json({ error: "The response from the AI was empty or malformed." });
    }

    if (userStats.length > 0) {
      const today = new Date().toDateString();
      const lastQueryDay = new Date(
        userStats[0].last_query_timestamp
      ).toDateString();
      const updateQuery =
        today === lastQueryDay
          ? `UPDATE user_query_stats SET queries_today = queries_today + 1, last_query_timestamp = NOW() WHERE user_id = ?`
          : `UPDATE user_query_stats SET queries_today = 1, last_query_timestamp = NOW() WHERE user_id = ?`;
      await conn.query(updateQuery, [userId]);
    } else {
      const insertQuery = `INSERT INTO user_query_stats (user_id, queries_today, last_query_timestamp) VALUES (?, 1, NOW())`;
      await conn.query(insertQuery, [userId]);
    }

    res.json({ response: text, chats: chat.status });
  } catch (err) {
    await chat?.refund();
    if (err?.status === 503) return res.status(503).json({ error: err.message });
    console.error("Server Error:", err);
    res
      .status(500)
      .json({ error: err.message || "An unknown server error occurred." });
  } finally {
    if (conn) conn.release();
  }
});

// 6. Ephemeris endpoint - Get planet positions for any date
app.post("/api/ephemeris", async (req, res) => {
  const { authorization } = req.headers;
  const { userId, year, month, day, time, location, houseSystem = "P" } = req.body;

  try {
    // === AUTHENTICATION ===
    if (!authorization) {
      return res.status(400).json({
        error: "Missing JWT token in Authorization header."
      });
    }

    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ error: "Invalid JWT token" });
    }

    if (verified.data.user.id !== userId) {
      return res.status(403).json({
        error: "Forbidden: You can only request your own data.",
      });
    }

    // === CALCULATE EPHEMERIS ===
    const chartData = await calculateChart(
      year,
      month,
      day,
      time,
      location,
      true, // Include houses
      houseSystem
    );

    // Return lightweight response (no saving to DB)
    res.json(chartData);

  } catch (err) {
    console.error("Ephemeris endpoint error:", err.message);
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

// 7. Transit range endpoint - Get paginated planet positions for a date range
app.post("/api/transit-range", async (req, res) => {
  const { authorization } = req.headers;
  const { userId, start, end, offset = 0, limit = null } = req.body;

  try {
    if (!authorization) {
      return res.status(400).json({ error: "Missing JWT token in Authorization header." });
    }

    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ error: "Invalid JWT token" });
    }

    if (verified.data.user.id !== userId) {
      return res.status(403).json({ error: "Forbidden: You can only request your own data." });
    }

    if (!start || !end) {
      return res.status(400).json({ error: "start and end dates are required" });
    }

    const result = calculateTransitRange(start, end, Number(offset) || 0, limit ? Number(limit) : null);
    res.json(result);

  } catch (err) {
    console.error("Transit range endpoint error:", err.message);
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

// 8. Chat endpoints

const buildConversationTitle = (message) => {
  if (!message || typeof message !== "string") return "New Chat";
  const normalized = message.trim().replace(/\s+/g, " ");
  if (!normalized) return "New Chat";
  return normalized.length > 60 ? `${normalized.substring(0, 60)}...` : normalized;
};

const normalizeJson = (value, fallback) => {
  if (value === undefined || value === null) return JSON.stringify(fallback);
  if (typeof value === "string") return value;
  return JSON.stringify(value);
};

const parseJsonSafely = (value, fallback) => {
  if (!value) return fallback;
  try {
    return typeof value === "string" ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
};

const resolveConversationId = async (
  conn,
  { userId, conversationId, userMessage, createIfMissing = true }
) => {
  if (conversationId) {
    const normalizedConversationId = Number(conversationId);
    if (!Number.isInteger(normalizedConversationId) || normalizedConversationId <= 0) {
      throw new Error("conversationId must be a valid integer");
    }
    const existingConversation = await conn.query(
      "SELECT id FROM conversations WHERE id = ? AND user_id = ?",
      [normalizedConversationId, userId]
    );
    if (existingConversation.length === 0) {
      throw new Error("Conversation not found");
    }
    return normalizedConversationId;
  }

  if (!createIfMissing) return null;

  const createConversationResult = await conn.query(
    "INSERT INTO conversations (user_id, title) VALUES (?, ?)",
    [userId, buildConversationTitle(userMessage)]
  );
  return Number(createConversationResult.insertId);
};

// POST /api/chat - Submit a chat message and get AI response
app.post("/api/chat", async (req, res) => {
  let conn;
  let chat;
  const { authorization } = req.headers;
  const {
    userId,
    conversationId,
    userMessage,
    finalUserMessage,
    chartData,
    chatHistoryContext,
    saveToHistory = true,
    transitTimestamp,
    transitRange,
    progressed,
    progressedEventIds,
    progressedTimezones,
    houseSystem = "P",
    imageData,
    files,
  } = req.body;

  const attachedFiles = normalizeAttachedFiles({ files, imageData });
  const modelQuestion = getMessageTextForModel(userMessage, attachedFiles);

  try {
    // === 1. AUTHENTICATION ===
    if (!authorization) {
      return res.status(400).json({
        error: "Missing JWT token in Authorization header."
      });
    }

    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ error: "Invalid JWT token" });
    }

    if (verified.data.user.id !== userId) {
      console.error("Chat auth mismatch:", {
        jwtUserId: verified.data.user.id,
        requestUserId: userId,
        conversationId,
      });
      return res.status(403).json({
        error: "Forbidden: You can only request your own data."
      });
    }

    // === 2. VALIDATION ===
    if (!modelQuestion) {
      return res.status(400).json({ error: "userMessage or files are required" });
    }

    // === 3. RATE LIMITING ===
    conn = await pool.getConnection();

    const checkQuery = `SELECT queries_today, last_query_timestamp FROM user_query_stats WHERE user_id = ?`;
    const userStats = await conn.query(checkQuery, [userId]);

    if (userStats.length > 0) {
      const lastQueryTimestamp = userStats[0].last_query_timestamp;
      const lastQueryDay = new Date(lastQueryTimestamp).toDateString();
      const today = new Date().toDateString();

      if (today === lastQueryDay && userStats[0].queries_today >= DAILY_QUERY_LIMIT) {
        conn.release();
        return res.status(429).json({
          error: `Query limit of ${DAILY_QUERY_LIMIT} per day reached. Please try again tomorrow.`
        });
      }
    }

    // === 4. PARSE CHART DATA ===
    let parsedChartData = [];
    let eventIdsUsed = [];

    if (chartData) {
      try {
        parsedChartData = typeof chartData === "string"
          ? JSON.parse(chartData)
          : chartData;
        eventIdsUsed = parsedChartData.map(event => event.event_id);
      } catch (err) {
        if (conn) conn.release();
        return res.status(400).json({ error: "Invalid chartData JSON" });
      }
    }

    // Resolve conversation early so prior messages can be used as context.
    let targetConversationId = conversationId || null;
    if (targetConversationId) {
      targetConversationId = await resolveConversationId(conn, {
        userId,
        conversationId: targetConversationId,
        userMessage: modelQuestion,
        createIfMissing: false,
      });
    }

    // === 5. BUILD ASTROLOGICAL CONTEXT ===
    let finalChartDataString = "";
    let chartContext = "";

    if (parsedChartData.length > 0) {
      for (const event of parsedChartData) {
        chartContext += `\n\n--- ${event.label} ---\n`;
        chartContext += JSON.stringify(event.event_data, null, 2);
      }
      finalChartDataString = JSON.stringify(parsedChartData, null, 2);
    } else {
      chartContext = "\n\nNo specific birth charts provided. This is a general astrology question.\n";
    }

    // Handle progressed charts if requested
    let progressedContext = "";
    if (progressed && progressedEventIds?.length > 0) {
      try {
        const charts = Array.isArray(parsedChartData) ? parsedChartData : [parsedChartData];
        progressedContext = addProgressedCharts(charts, progressedEventIds, chartAt);
        finalChartDataString = JSON.stringify(charts, null, 2);
      } catch (e) {
        console.error("Error processing progressed charts:", e.message);
      }
    }

    // Handle transits if requested
    let transitContext = "";
    if (transitRange?.start && transitRange?.end) {
      try {
        const rangeOffset = Number(transitRange.offset) || 0;
        const rangeLimit = transitRange.limit ? Number(transitRange.limit) : null;
        console.log(`Calculating transit range: ${transitRange.start} to ${transitRange.end} (offset=${rangeOffset}, limit=${rangeLimit ?? "all"})`);
        const result = calculateTransitRange(transitRange.start, transitRange.end, rangeOffset, rangeLimit);
        const paginationNote = result.hasMore
          ? ` [showing days ${rangeOffset + 1}–${rangeOffset + result.returnedDays} of ${result.totalDays}]`
          : ` [${result.totalDays} day${result.totalDays !== 1 ? "s" : ""}]`;
        transitContext = `\n\n**Transit Positions (${transitRange.start} to ${transitRange.end}, noon UT${paginationNote}):**\n\`\`\`\n${result.table}\n\`\`\``;
      } catch (e) {
        console.error("Error processing transit range:", e.message);
      }
    } else if (transitTimestamp) {
      try {
        const transitDate = DateTime.fromISO(transitTimestamp, {
          setZone: true,
        });
        if (transitDate.isValid) {
          const cityData = cityTimezones.cityMapping.find(
            (c) => c.timezone === transitDate.zoneName
          );
          const transitLocation = cityData
            ? `${cityData.city}, ${cityData.country}`
            : "Greenwich, UK";

          const transitChart = await calculateChart(
            transitDate.year,
            transitDate.month,
            transitDate.day,
            transitDate.toFormat("HH:mm:ss"),
            transitLocation,
            false,
            houseSystem
          );
          transitContext = `\n\n**Transit Chart for ${transitDate.toFormat(
            "yyyy-MM-dd HH:mm"
          )}:**\n---\n${JSON.stringify(transitChart, null, 2)}\n---`;
        }
      } catch (e) {
        console.error("Error processing transit chart:", e.message);
      }
    }

    // Frontend is responsible for building contextual user message payload
    // (critical for encrypted chats where server cannot decrypt DB history).
    const modelUserMessage =
      typeof finalUserMessage === "string" && finalUserMessage.trim()
        ? finalUserMessage
        : modelQuestion;

    // Real zodiacal releasing dates for Plus members, only when the question is about releasing
    const zrContext = parsedChartData.length > 0
      ? await releasingForUser(conn, userId, parsedChartData, modelQuestion, modelUserMessage)
      : "";

    // === 6. CALL GEMINI API ===
    const systemPrompt = parsedChartData.length > 0
      ? `
      You are an expert astrologer with deep knowledge of various astrological techniques including natal charts, synastry, composite charts, progressed charts, astrocartography, and zodiacal releasing.
      Analyze the following astrological data and answer the user's question based on it. Provide a thoughtful, detailed, and insightful interpretation without unnecessary flattery.
      **Astrological Data:**
      ---
      ${finalChartDataString}
      ---
      ${progressedContext}
      ${transitContext}
      ${zrContext}
      **User's Question:**
      ${modelUserMessage}
      **Your Interpretation:**
    `
      : `
      You are an expert astrologer with deep knowledge of various astrological techniques including natal charts, synastry, composite charts, progressed charts, astrocartography, and zodiacal releasing.
      Answer the user's general astrology question with thoughtful, detailed, and insightful interpretation without unnecessary flattery.
      **User's Question:**
      ${modelUserMessage}
      **Your Interpretation:**
    `;

    const parts = [{ text: systemPrompt }];
    for (const f of attachedFiles) {
      if (f?.data && f?.mimeType) {
        parts.push({ inlineData: { mimeType: f.mimeType, data: f.data } });
      }
    }

    chat = await takeChat(conn, userId);
    if (!chat.ok) return res.status(429).json({ error: chat.message, limitReached: true, chats: chat.status });

    const vertexClient = await getVertexClient();
    const geminiResponse = await generateWithRetry(vertexClient, getVertexGenerateContentUrl(), {
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 4096,
        thinkingConfig: { thinkingBudget: 512 },
      },
    });

    const text = geminiResponse?.data?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!text) {
      throw new Error("No response from Gemini API");
    }

    // === 7. SAVE TO DATABASE (if requested) ===
    let messageId = null;
    if (saveToHistory || !targetConversationId) {
      targetConversationId = await resolveConversationId(conn, {
        userId,
        conversationId,
        userMessage: modelQuestion,
        createIfMissing: true,
      });
    }

    if (saveToHistory) {

      const insertQuery = `
        INSERT INTO chat_messages
        (user_id, conversation_id, user_message, assistant_response, event_ids_used, query_metadata, is_saved)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `;

      const metadata = {
        transitTimestamp,
        transitRange,
        progressed,
        progressedEventIds,
        progressedTimezones,
        houseSystem
      };

      const insertResult = await conn.query(insertQuery, [
        userId,
        targetConversationId,
        modelQuestion,
        text,
        JSON.stringify(eventIdsUsed),
        JSON.stringify(metadata),
        true
      ]);

      messageId = insertResult.insertId;
    }

    // === 8. UPDATE RATE LIMIT STATS ===
    const lastQueryDay = userStats.length > 0
      ? new Date(userStats[0].last_query_timestamp).toDateString()
      : null;
    const today = new Date().toDateString();

    if (lastQueryDay === today) {
      await conn.query(
        `UPDATE user_query_stats SET queries_today = queries_today + 1, last_query_timestamp = NOW() WHERE user_id = ?`,
        [userId]
      );
    } else {
      await conn.query(
        `INSERT INTO user_query_stats (user_id, queries_today, last_query_timestamp) VALUES (?, 1, NOW())
         ON DUPLICATE KEY UPDATE queries_today = 1, last_query_timestamp = NOW()`,
        [userId]
      );
    }

    // === 9. RETURN RESPONSE ===
    res.json({
      response: text,
      messageId: messageId,
      conversationId: targetConversationId,
      saved: saveToHistory,
      chats: chat.status
    });

  } catch (err) {
    await chat?.refund();
    const statusCode = Number.isInteger(err?.response?.status)
      ? err.response.status
      : Number.isInteger(err?.status)
        ? err.status
        : 500;

    const responseMessage =
      err?.response?.data?.error?.message ||
      err?.response?.data?.error ||
      err?.response?.data?.message ||
      err?.message ||
      "Internal server error";

    console.error("Chat endpoint error:", {
      statusCode,
      message: responseMessage,
      upstreamData: err?.response?.data || null,
    });

    res.status(statusCode).json({ error: responseMessage });
  } finally {
    if (conn) conn.release();
  }
});

// GET /api/chat/:userId/conversation/:conversationId - Retrieve all messages for a conversation
app.get("/api/chat/:userId/conversation/:conversationId", async (req, res) => {
  let conn;
  const { authorization } = req.headers;
  const { userId, conversationId } = req.params;
  const requestedLimit = parseInt(req.query.limit, 10);
  const requestedOffset = parseInt(req.query.offset, 10);
  const limit = Number.isInteger(requestedLimit) && requestedLimit > 0
    ? Math.min(requestedLimit, 100)
    : 50;
  const offset = Number.isInteger(requestedOffset) && requestedOffset >= 0
    ? requestedOffset
    : 0;

  try {
    if (!authorization) {
      return res.status(400).json({ error: "Missing JWT token" });
    }

    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ error: "Invalid JWT token" });
    }

    if (verified.data.user.id !== userId) {
      return res.status(403).json({
        error: "Forbidden: You can only access your own chat history."
      });
    }

    const normalizedConversationId = Number(conversationId);
    if (!Number.isInteger(normalizedConversationId) || normalizedConversationId <= 0) {
      return res.status(400).json({ error: "conversationId must be a valid integer" });
    }

    conn = await pool.getConnection();

    const ownershipCheck = await conn.query(
      "SELECT id FROM conversations WHERE id = ? AND user_id = ?",
      [normalizedConversationId, userId]
    );
    if (ownershipCheck.length === 0) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    const messagesQuery = `
      SELECT
        message_id as messageId,
        conversation_id as conversationId,
        user_message as userMessage,
        assistant_response as assistantResponse,
        user_message_encrypted as userMessageEncrypted,
        assistant_response_encrypted as assistantResponseEncrypted,
        encryption_iv_user as encryptionIVUser,
        encryption_iv_assistant as encryptionIVAssistant,
        is_encrypted as isEncrypted,
        event_ids_used as eventIdsUsed,
        created_at as createdAt
      FROM chat_messages
      WHERE user_id = ? AND conversation_id = ? AND is_saved = TRUE
      ORDER BY created_at ASC
      LIMIT ? OFFSET ?
    `;

    const messages = await conn.query(messagesQuery, [userId, normalizedConversationId, limit, offset]);
    const formattedMessages = messages.map((msg) => ({
      ...msg,
      eventIdsUsed: parseJsonSafely(msg.eventIdsUsed, [])
    }));

    const countQuery = `
      SELECT COUNT(*) as total
      FROM chat_messages
      WHERE user_id = ? AND conversation_id = ? AND is_saved = TRUE
    `;
    const countResult = await conn.query(countQuery, [userId, normalizedConversationId]);
    const total = countResult[0]?.total || 0;

    res.json({
      conversationId: normalizedConversationId,
      messages: formattedMessages,
      total,
      limit,
      offset,
      hasMore: offset + formattedMessages.length < total,
      nextOffset: offset + formattedMessages.length < total
        ? offset + formattedMessages.length
        : null
    });
  } catch (err) {
    console.error("Get conversation chat history error:", err.message);
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});

// GET /api/chat-sessions/:userId - List all unique chat sessions for a user
app.get("/api/chat-sessions/:userId", async (req, res) => {
  let conn;
  const { authorization } = req.headers;
  const { userId } = req.params;

  try {
    // === AUTHENTICATION ===
    if (!authorization) {
      return res.status(400).json({ error: "Missing JWT token" });
    }

    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ error: "Invalid JWT token" });
    }

    if (verified.data.user.id !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    // === FETCH SESSIONS ===
    conn = await pool.getConnection();

    const sessionsQuery = `
      SELECT
        c.id as conversationId,
        c.title as title,
        c.created_at as createdAt,
        MAX(m.created_at) as lastMessageAt,
        COUNT(m.message_id) as messageCount
      FROM conversations c
      LEFT JOIN chat_messages m
        ON m.conversation_id = c.id AND m.is_saved = TRUE
      WHERE c.user_id = ?
      GROUP BY c.id, c.title, c.created_at
      ORDER BY COALESCE(MAX(m.created_at), c.created_at) DESC
    `;

    const sessions = await conn.query(sessionsQuery, [userId]);

    res.json({
      sessions: sessions.map((session) => ({
        conversationId: Number(session.conversationId),
        title: session.title || "New Chat",
        createdAt: session.createdAt,
        lastMessageAt: session.lastMessageAt,
        messageCount: Number(session.messageCount) || 0
      }))
    });

  } catch (err) {
    console.error("Get sessions error:", err.message);
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});

// DELETE /api/chat/:messageId - Delete a single message from chat history
app.delete("/api/chat/:messageId", async (req, res) => {
  let conn;
  const { authorization } = req.headers;
  const { messageId } = req.params;

  try {
    // === AUTHENTICATION ===
    if (!authorization) {
      return res.status(400).json({ error: "Missing JWT token" });
    }

    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ error: "Invalid JWT token" });
    }

    const userId = verified.data.user.id;

    // === DELETE MESSAGE ===
    conn = await pool.getConnection();

    // First verify the message belongs to this user
    const checkQuery = `SELECT user_id FROM chat_messages WHERE message_id = ?`;
    const checkResult = await conn.query(checkQuery, [messageId]);

    if (checkResult.length === 0) {
      conn.release();
      return res.status(404).json({ error: "Message not found" });
    }

    if (checkResult[0].user_id !== userId) {
      conn.release();
      return res.status(403).json({ error: "Forbidden: Not your message" });
    }

    // Delete the message
    const deleteQuery = `DELETE FROM chat_messages WHERE message_id = ?`;
    await conn.query(deleteQuery, [messageId]);

    res.json({
      success: true,
      message: "Message deleted successfully"
    });

  } catch (err) {
    console.error("Delete message error:", err.message);
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});

// DELETE /api/chat-conversation/:userId/:conversationId - Clear entire conversation
app.delete("/api/chat-conversation/:userId/:conversationId", async (req, res) => {
  let conn;
  const { authorization } = req.headers;
  const { userId, conversationId } = req.params;

  try {
    if (!authorization) {
      return res.status(400).json({ error: "Missing JWT token" });
    }

    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ error: "Invalid JWT token" });
    }

    if (verified.data.user.id !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const normalizedConversationId = Number(conversationId);
    if (!Number.isInteger(normalizedConversationId) || normalizedConversationId <= 0) {
      return res.status(400).json({ error: "conversationId must be a valid integer" });
    }

    conn = await pool.getConnection();

    const ownershipCheck = await conn.query(
      "SELECT id FROM conversations WHERE id = ? AND user_id = ?",
      [normalizedConversationId, userId]
    );
    if (ownershipCheck.length === 0) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    const deleteMessagesResult = await conn.query(
      "DELETE FROM chat_messages WHERE user_id = ? AND conversation_id = ?",
      [userId, normalizedConversationId]
    );

    await conn.query(
      "UPDATE conversations SET updated_at = NOW() WHERE id = ?",
      [normalizedConversationId]
    );

    res.json({
      success: true,
      deletedCount: deleteMessagesResult.affectedRows,
      message: "Conversation cleared successfully"
    });
  } catch (err) {
    console.error("Delete conversation error:", err.message);
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});

// 8. Encryption endpoints

// POST /api/crypto/init-keys - Initialize encryption keys for a user
app.post("/api/crypto/init-keys", async (req, res) => {
  let conn;
  const { authorization } = req.headers;
  const {
    userId,
    encryptedMasterKey,
    keyDerivationSalt,
    masterKeyIV,
    encryptedMasterKeyRecovery,
    recoveryKeyIV
  } = req.body;

  try {
    // === AUTHENTICATION ===
    if (!authorization) {
      return res.status(400).json({ error: "Missing JWT token" });
    }

    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ error: "Invalid JWT token" });
    }

    if (verified.data.user.id !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    // === CHECK IF KEYS ALREADY EXIST ===
    conn = await pool.getConnection();
    const existing = await conn.query(
      "SELECT key_id FROM user_encryption_keys WHERE user_id = ?",
      [userId]
    );

    if (existing.length > 0) {
      conn.release();
      return res.status(400).json({ error: "Encryption keys already initialized" });
    }

    // === INSERT ENCRYPTION KEYS ===
    await conn.query(
      `INSERT INTO user_encryption_keys
       (user_id, encrypted_master_key, key_derivation_salt, master_key_iv,
        encrypted_master_key_recovery, recovery_key_iv, key_version)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [userId, encryptedMasterKey, keyDerivationSalt, masterKeyIV,
       encryptedMasterKeyRecovery, recoveryKeyIV]
    );

    res.json({ success: true, message: "Encryption keys initialized" });

  } catch (err) {
    console.error("Init keys error:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});

// GET /api/crypto/keys/:userId - Retrieve encrypted key material
app.get("/api/crypto/keys/:userId", async (req, res) => {
  let conn;
  const { authorization } = req.headers;
  const { userId } = req.params;

  try {
    // === AUTHENTICATION ===
    if (!authorization) {
      return res.status(400).json({ error: "Missing JWT token" });
    }

    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ error: "Invalid JWT token" });
    }

    if (verified.data.user.id !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    // === FETCH ENCRYPTION KEYS ===
    conn = await pool.getConnection();
    const keys = await conn.query(
      `SELECT encrypted_master_key, key_derivation_salt, master_key_iv,
              key_version, encrypted_master_key_recovery, recovery_key_iv
       FROM user_encryption_keys WHERE user_id = ?`,
      [userId]
    );

    if (keys.length === 0) {
      return res.json({ exists: false });
    }

    res.json({
      exists: true,
      encryptedMasterKey: keys[0].encrypted_master_key,
      keyDerivationSalt: keys[0].key_derivation_salt,
      masterKeyIV: keys[0].master_key_iv,
      keyVersion: keys[0].key_version,
      encryptedMasterKeyRecovery: keys[0].encrypted_master_key_recovery,
      recoveryKeyIV: keys[0].recovery_key_iv
    });

  } catch (err) {
    console.error("Get keys error:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});

// POST /api/chat/save-encrypted - Save encrypted messages
app.post("/api/chat/save-encrypted", async (req, res) => {
  let conn;
  const { authorization } = req.headers;
  const {
    userId,
    conversationId,
    conversationTitle,
    userMessageEncrypted,
    assistantResponseEncrypted,
    encryptionIVUser,
    encryptionIVAssistant,
    eventIdsUsed,
    queryMetadata
  } = req.body;

  try {
    // === AUTHENTICATION ===
    if (!authorization) {
      return res.status(400).json({ error: "Missing JWT token" });
    }

    const verified = await supabase.auth.getUser(authorization);
    if (!verified?.data?.user) {
      return res.status(400).json({ error: "Invalid JWT token" });
    }

    if (verified.data.user.id !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    // === INSERT ENCRYPTED MESSAGE ===
    conn = await pool.getConnection();
    const targetConversationId = await resolveConversationId(conn, {
      userId,
      conversationId,
      userMessage: conversationTitle || "Encrypted message",
      createIfMissing: true,
    });

    const insertQuery = `
      INSERT INTO chat_messages
      (user_id, conversation_id, user_message, assistant_response,
       user_message_encrypted, assistant_response_encrypted,
       encryption_iv_user, encryption_iv_assistant,
       event_ids_used, query_metadata, is_encrypted, is_saved)
      VALUES (?, ?, '', '', ?, ?, ?, ?, ?, ?, TRUE, TRUE)
    `;

    const result = await conn.query(insertQuery, [
      userId,
      targetConversationId,
      userMessageEncrypted,
      assistantResponseEncrypted,
      encryptionIVUser,
      encryptionIVAssistant,
      normalizeJson(eventIdsUsed, []),
      normalizeJson(queryMetadata, {})
    ]);

    res.json({
      success: true,
      messageId: result.insertId,
      conversationId: targetConversationId
    });

  } catch (err) {
    console.error("Save encrypted chat error:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});

// Global body-size error handler (registered after route middleware).
app.use((err, req, res, next) => {
  if (err?.type === "entity.too.large") {
    return res.status(413).json({
      error: `Payload too large. Max request size is ${REQUEST_BODY_LIMIT}.`,
    });
  }
  return next(err);
});

// 8b. Account deletion (App Store guideline 5.1.1(v))
// DELETE /api/account - permanently deletes the signed-in user's data and Supabase account
app.delete("/api/account", async (req, res) => {
  const { authorization } = req.headers;
  if (!authorization) {
    return res.status(401).json({ error: "Missing JWT token" });
  }
  const verified = await supabase.auth.getUser(authorization);
  const userId = verified?.data?.user?.id;
  if (!userId) {
    return res.status(401).json({ error: "Invalid JWT token" });
  }

  let conn;
  try {
    conn = await pool.getConnection();
    const photoUrls = (await conn.query(
      "SELECT photo_url FROM astro_event_data WHERE user_id = ? AND photo_url IS NOT NULL",
      [userId]
    )).map((r) => r.photo_url);
    // Throws if Stripe can't cancel, which stops the deletion: nobody should pay for a deleted account.
    await cancelStripeFor(conn, userId);
    await conn.beginTransaction();
    // Other people's public links that show this user stop working.
    await revokeShares(conn, `user:${userId}`);
    const counts = {};
    for (const table of [
      "chat_messages",
      "conversations",
      "astro_event_data",
      "user_encryption_keys",
      "user_query_stats",
      "user_profiles",
      "synastry_summaries",
      "releasing_reports",
      "horoscope_reports",
      "plus_members",
      "chat_usage",
    ]) {
      const result = await conn.query(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
      counts[table] = result.affectedRows;
    }

    for (const [sql, label] of [
      ["DELETE FROM direct_messages WHERE sender_id = ? OR recipient_id = ?", "direct_messages"],
      ["DELETE FROM user_blocks WHERE blocker_id = ? OR blocked_id = ?", "user_blocks"],
      ["DELETE FROM user_reports WHERE reporter_id = ?", "user_reports"],
    ]) {
      const r = await conn.query(sql, sql.includes("OR") ? [userId, userId] : [userId]);
      counts[label] = r.affectedRows;
    }

    const { error: authError } = await supabase.auth.admin.deleteUser(userId);
    if (authError) {
      await conn.rollback();
      console.error("Account deletion: Supabase deleteUser failed:", authError.message);
      return res.status(500).json({ error: "Could not delete the account. Please try again." });
    }

    await conn.commit();
    for (const url of photoUrls) await deletePhotoByUrl(getVertexClient, url);
    console.log(`Account deleted for user ${userId}:`, counts);
    res.json({ success: true });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    console.error("Account deletion error:", err.message);
    res.status(500).json({ error: "Could not delete the account. Please try again." });
  } finally {
    if (conn) conn.release();
  }
});

// 8c. Profiles and synastry comparisons (see synastry.js)
registerSynastryRoutes(app, {
  pool, supabase, getVertexClient, getVertexGenerateContentUrl, dailyQueryLimit: DAILY_QUERY_LIMIT,
});

// 8c2. Meet people: discovery, messages, blocking, reports (see meet.js)
registerMeetRoutes(app, { pool, supabase });

// 8c3. Pythia Plus: website checkout and subscription status (see plus-stripe.js)
registerPlusRoutes(app, { pool, supabase });
registerApplePlusRoutes(app, { pool, supabase });

// Monthly chat limits (see chat-limit.js)
registerChatLimitRoutes(app, { pool, supabase });

// Direct updates for the phone app (see app-updates.js)
registerAppUpdateRoutes(app);

// 8c4. Zodiacal releasing reports, for Plus members (see releasing-report.js)
registerReleasingRoutes(app, {
  pool, supabase, getVertexClient, getVertexGenerateContentUrl, dailyQueryLimit: DAILY_QUERY_LIMIT,
});

// 8c5. Personal horoscopes for a calendar year, for Plus members (see horoscope-report.js)
registerHoroscopeRoutes(app, {
  pool, supabase, getVertexClient, getVertexGenerateContentUrl, dailyQueryLimit: DAILY_QUERY_LIMIT,
});

// 8c6. Monthly horoscopes, free for everyone signed in (see monthly-horoscope.js)
registerMonthlyHoroscopeRoutes(app, { pool, supabase });

// 8c7. The transit calendar beside a yearly horoscope (see horoscope-calendar.js)
registerHoroscopeCalendarRoutes(app, { pool, supabase });

// 8d. Link previews for shared comparisons (see share-preview.js)
registerSharePreview(app, { pool });

// 9. Start the server
// Recalculating rewrites every saved chart, so it only runs when explicitly asked for.
function onServerStarted() {
  if (process.env.RECALCULATE_CHARTS_ON_STARTUP === "true") return recalculateAllChartsOnStartup();
}

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
    onServerStarted();
  });
}

// Exported for the tests in __tests__/.
module.exports = { app, calculateChart, chartAt, onServerStarted };
