// Profiles, chart photos and synastry comparisons.

const crypto = require("crypto");
const express = require("express");
const { generateWithRetry } = require("./vertex-generation");
const { chartHouses, houseOverlays } = require("./synastry-houses");
const { buildComparisonReading, FEATURED_POINTS, featuredContacts, closestContacts, featuredSection, houseSection } = require("./synastry-reading");
//
// Routes (all require a Supabase JWT in the Authorization header):
//   GET    /api/profile                 your own profile (defaults if none yet)
//   PUT    /api/profile                 update your profile
//   GET    /api/profiles                public profiles you can compare with (excludes you)
//   GET    /api/profiles/:userId        one public profile, with its full chart
//   POST   /api/synastry                compare two subjects and get a chart reading
//   GET    /api/synastry                your saved comparisons (newest first)
//   DELETE /api/synastry/:id            delete one of your saved comparisons
//   POST   /api/synastry/:id/share      create (or return) a public link for a comparison
//   DELETE /api/synastry/:id/share      stop sharing it
//   GET    /api/shared/:token           public, no sign-in: the shared comparison
//   PUT    /api/profile/me              mark one of your saved charts as "This is me" (or null)
//   PUT    /api/astro-event/:id/photo   upload/replace a saved chart's photo (raw JPEG/PNG/WebP body)
//   DELETE /api/astro-event/:id/photo   remove a saved chart's photo
//
// A "subject" is { type: "event", id: <your astro_event_data id> }
//             or { type: "user", id: <user uuid> } (yourself, or a user with a public profile).

const SIGNS = [
  "Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo",
  "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces",
];
const LOOKING_FOR = ["friends", "dating", "networking", "anything"];
const RELATIONSHIPS = ["general", "romantic", "friendship", "work", "family"];
const PHOTOS_BUCKET = process.env.PHOTOS_BUCKET || "pythia_photo_url";
const PHOTO_PREFIX = `https://storage.googleapis.com/${PHOTOS_BUCKET}/`;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

// Detects the image type from its first bytes; returns null for anything else.
function imageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WEBP") return { mime: "image/webp", ext: "webp" };
  return null;
}

// Deletes a photo object if the URL points into our bucket. Never throws.
async function deletePhotoByUrl(getClient, url) {
  if (typeof url !== "string" || !url.startsWith(PHOTO_PREFIX)) return;
  const name = url.slice(PHOTO_PREFIX.length);
  try {
    const client = await getClient();
    await client.request({
      url: `https://storage.googleapis.com/storage/v1/b/${PHOTOS_BUCKET}/o/${encodeURIComponent(name)}`,
      method: "DELETE",
    });
  } catch (err) {
    if (err?.response?.status !== 404) console.error("Photo delete failed:", name, err.message);
  }
}

// Inter-chart aspects used for synastry, with the maximum orb in degrees.
const SYNASTRY_ASPECTS = [
  { name: "conjunction", angle: 0, orb: 8 },
  { name: "opposition", angle: 180, orb: 8 },
  { name: "trine", angle: 120, orb: 7 },
  { name: "square", angle: 90, orb: 7 },
  { name: "sextile", angle: 60, orb: 5 },
];
const ASPECT_POINTS = [
  "Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn",
  "Uranus", "Neptune", "Pluto", "North Node", "Chiron",
];

function signOf(longitude) {
  if (typeof longitude !== "number" || Number.isNaN(longitude)) return null;
  return SIGNS[Math.floor((((longitude % 360) + 360) % 360) / 30)];
}

function parseEventData(value) {
  if (!value) return {};
  if (typeof value === "string") {
    try { return JSON.parse(value) || {}; } catch { return {}; }
  }
  return value;
}

// Meet people is 18+. The birth date comes from the person's own "This is me" chart:
// meta.inputs (year/month/day) on current charts, meta.date ("YYYY-MM-DD ... UTC") on old ones.
const MEET_MIN_AGE = 18;

function chartBirthDate(chart) {
  const inputs = chart?.meta?.inputs;
  let year, month, day;
  if (inputs && inputs.year && inputs.month && inputs.day) {
    [year, month, day] = [Number(inputs.year), Number(inputs.month), Number(inputs.day)];
  } else if (typeof chart?.meta?.date === "string") {
    const m = chart.meta.date.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function isAdultChart(chart, now = new Date()) {
  const b = chartBirthDate(chart);
  if (!b) return false;
  let age = now.getUTCFullYear() - b.year;
  const m = now.getUTCMonth() + 1, d = now.getUTCDate();
  if (m < b.month || (m === b.month && d < b.day)) age -= 1;
  return age >= MEET_MIN_AGE;
}

// Sun, Moon and Rising signs for list views.
function bigThree(chart) {
  const positions = chart?.positions || {};
  return {
    sun: positions.Sun?.sign || signOf(positions.Sun?.longitude),
    moon: positions.Moon?.sign || signOf(positions.Moon?.longitude),
    rising: chartHouses(chart) ? signOf(chartHouses(chart).ascendant ?? chartHouses(chart).cusps[0]) : null,
  };
}

// Pairs of points between chart A and chart B that form a major aspect, tightest first.
function synastryAspects(chartA, chartB) {
  const a = chartA?.positions || {};
  const b = chartB?.positions || {};
  const pointsA = { ...a };
  const pointsB = { ...b };
  // The Ascendant only counts when that chart's birth time is known (not the 12:00 default).
  const housesA = chartHouses(chartA), housesB = chartHouses(chartB);
  if (housesA) pointsA.Ascendant = { longitude: housesA.ascendant };
  if (housesB) pointsB.Ascendant = { longitude: housesB.ascendant };
  const names = [...ASPECT_POINTS, "Ascendant"];
  const found = [];
  for (const nameA of names) {
    const pA = pointsA[nameA];
    if (!Number.isFinite(pA?.longitude)) continue;
    for (const nameB of names) {
      const pB = pointsB[nameB];
      if (!Number.isFinite(pB?.longitude)) continue;
      let separation = Math.abs(pA.longitude - pB.longitude) % 360;
      if (separation > 180) separation = 360 - separation;
      for (const aspect of SYNASTRY_ASPECTS) {
        const orb = Math.abs(separation - aspect.angle);
        if (orb <= aspect.orb) {
          found.push({ a: nameA, b: nameB, aspect: aspect.name, orb: Math.round(orb * 10) / 10 });
          break;
        }
      }
    }
  }
  return found.sort((x, y) => x.orb - y.orb);
}

const PROMPT_ASPECT_LIMIT = 30;

// Compact chart description for the prompt: points with sign, degree and house.
const HOUSE_SYSTEM_NAMES = { P: "Placidus", W: "Whole Sign", E: "Equal", K: "Koch", O: "Porphyry", R: "Regiomontanus", C: "Campanus" };

function describeChart(chart) {
  const positions = chart?.positions || {};
  const houses = chartHouses(chart);
  const lines = Object.entries(positions).map(([name, p]) => {
    const sign = p.sign || signOf(p.longitude);
    const deg = p.sign_degrees !== undefined ? ` ${p.sign_degrees}°` : "";
    const house = houses && p.house ? `, house ${p.house}` : "";
    const retro = typeof p.speed === "number" && p.speed < 0 ? ", retrograde" : "";
    return `- ${name}: ${sign}${deg}${house}${retro}`;
  });
  if (houses) {
    lines.push(`- House system: ${HOUSE_SYSTEM_NAMES[houses.system] || houses.system || "Placidus"}`);
    lines.push(`- Ascendant: ${signOf(houses.ascendant ?? houses.cusps[0])}`);
    if (houses.mc !== null) lines.push(`- Midheaven: ${signOf(houses.mc)}`);
  } else {
    lines.push("- Birth time unknown (or saved at the 12:00 default): ignore houses and the Ascendant for this chart.");
  }
  return lines.join("\n");
}

function relationshipFocus(relationship) {
  switch (relationship) {
    case "romantic": return "a romantic relationship";
    case "friendship": return "a friendship";
    case "work": return "a working relationship";
    case "family": return "a family relationship";
    default: return "a relationship of any kind (romantic, friendship or working)";
  }
}

// House overlays for the prompt: where each person's planets fall in the other's houses.
function describeOverlays(labelA, labelB, chartA, chartB) {
  const { aInB, bInA } = houseOverlays(chartA, chartB);
  const list = (planetsOwner, housesOwner, overlays) => overlays
    ? overlays.map((o) => `- ${planetsOwner}'s ${o.planet} (${o.planetSign}) in ${housesOwner}'s house ${o.house} (cusp in ${o.houseSign})`).join("\n")
    : `- ${housesOwner}'s birth time is unknown, so ${planetsOwner}'s planets can't be placed in ${housesOwner}'s houses.`;
  return `${list(labelA, labelB, aInB)}\n${list(labelB, labelA, bInA)}`;
}

function buildSynastryPrompt({ labelA, labelB, chartA, chartB, aspects, relationship }) {
  const aspectLines = aspects
    .map((x, index) => `- [[aspect:${index + 1}]] ${labelA}'s ${x.a} ${x.aspect} ${labelB}'s ${x.b} (orb ${x.orb}°)`)
    .join("\n") || "- No major inter-chart aspects within orb.";
  return `
You are an expert astrologer. Write a quick, honest synastry summary of ${labelA} and ${labelB}, focused on ${relationshipFocus(relationship)}.
Use only the data below. Refer to them by name. Be warm but not flattering, and mention real challenges.

Reply with JSON only, matching the response schema:
- "pros": exactly 4 strengths of this pairing, each ONE short sentence (max ~15 words), plain text, no aspect names.
- "cons": exactly 4 challenges of this pairing, each ONE short sentence (max ~15 words), plain text, no aspect names.
- "summary": the full write-up below, as Markdown.
Cite the exact supporting aspect IDs in the form [[aspect:1]] after each pro and con and each aspect-based statement in the summary. Use one marker per aspect. Only cite IDs in the supplied inter-chart list. Cite more than one where needed. Write no quick pros or cons if the list has no aspects.

Summary format (Markdown, about 250–350 words):
**Overall** – 2–3 sentences on the core dynamic.
**Strengths** – 3 bullets, each citing the aspect(s) behind it.
**Challenges** – 2–3 bullets, each citing the aspect(s) behind it.
**Tip** – one practical sentence.
Interpret the closest listed Chiron and North Node contacts for each chart where available and cite their IDs. Use only listed inter-chart aspects for these contacts.
Where house overlays are listed, weave the most telling ones (mention the planet's sign and the house's sign) (personal planets, angular houses 1, 4, 7, 10) into the summary as plain sentences without citation markers. Never invent houses for a chart whose birth time is unknown.

Do not predict events, give medical, legal or financial advice, or claim certainty.

**${labelA}'s natal chart**
${describeChart(chartA)}

**${labelB}'s natal chart**
${describeChart(chartB)}

**Inter-chart aspects (calculated, tightest first)**
${aspectLines}

**House overlays (calculated)**
${describeOverlays(labelA, labelB, chartA, chartB)}
`.trim();
}

function registerSynastryRoutes(app, deps) {
  const { pool, supabase, getVertexClient, getVertexGenerateContentUrl, dailyQueryLimit } = deps;

  async function authenticate(req, res) {
    const { authorization } = req.headers;
    if (!authorization) {
      res.status(401).json({ error: "Missing JWT token" });
      return null;
    }
    const verified = await supabase.auth.getUser(authorization);
    const userId = verified?.data?.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Invalid JWT token" });
      return null;
    }
    return userId;
  }

  function publicProfile(row, chart, { includeChart }) {
    const result = {
      userId: row.user_id,
      displayName: row.display_name,
      bio: row.bio,
      lookingFor: row.looking_for,
      photoUrl: row.event_photo_url || null,
      isPublic: !!row.is_public,
      signs: bigThree(chart),
    };
    if (includeChart) result.chart = chart || null;
    return result;
  }

  // Loads a subject's chart, enforcing who may use it.
  async function loadSubject(conn, requesterId, subject) {
    if (!subject || typeof subject !== "object") throw httpError(400, "Choose two charts to compare.");
    if (subject.type === "event") {
      const eventId = Number(subject.id);
      if (!Number.isInteger(eventId)) throw httpError(400, "Invalid chart.");
      const rows = await conn.query(
        "SELECT event_id, label, event_data, photo_url FROM astro_event_data WHERE event_id = ? AND user_id = ?",
        [eventId, requesterId]
      );
      if (!rows.length) throw httpError(404, "That saved chart wasn't found.");
      return { key: `event:${eventId}`, label: rows[0].label, chart: parseEventData(rows[0].event_data), photoUrl: rows[0].photo_url || null };
    }
    if (subject.type === "user") {
      const userId = String(subject.id || "");
      const rows = await conn.query(
        `SELECT p.user_id, p.display_name, p.is_public, e.event_data, e.photo_url
           FROM user_profiles p
           JOIN astro_event_data e ON e.event_id = p.chart_event_id AND e.user_id = p.user_id
          WHERE p.user_id = ?`,
        [userId]
      );
      const row = rows[0];
      if (!row || (userId !== requesterId && !row.is_public)) {
        throw httpError(404, userId === requesterId
          ? "Choose your own birth chart in your profile first."
          : "That profile isn't available.");
      }
      const label = row.display_name || (userId === requesterId ? "You" : "Pythia user");
      return { key: `user:${userId}`, label, chart: parseEventData(row.event_data), photoUrl: row.photo_url || null };
    }
    throw httpError(400, "Invalid chart type.");
  }

  // Current photo for each subject key ("event:<id>" of yours, or "user:<uuid>" that is you or public).
  async function subjectPhotos(conn, requesterId, keys) {
    const map = new Map();
    const eventIds = [...new Set(keys.filter((k) => k.startsWith("event:")).map((k) => Number(k.slice(6))).filter(Number.isInteger))];
    const userIds = [...new Set(keys.filter((k) => k.startsWith("user:")).map((k) => k.slice(5)))];
    if (eventIds.length) {
      const rows = await conn.query(
        `SELECT event_id, photo_url FROM astro_event_data WHERE user_id = ? AND event_id IN (${eventIds.map(() => "?").join(",")})`,
        [requesterId, ...eventIds]
      );
      for (const r of rows) map.set(`event:${r.event_id}`, r.photo_url || null);
    }
    if (userIds.length) {
      const rows = await conn.query(
        `SELECT p.user_id, e.photo_url FROM user_profiles p
           JOIN astro_event_data e ON e.event_id = p.chart_event_id AND e.user_id = p.user_id
          WHERE p.user_id IN (${userIds.map(() => "?").join(",")}) AND (p.is_public = 1 OR p.user_id = ?)`,
        [...userIds, requesterId]
      );
      for (const r of rows) map.set(`user:${r.user_id}`, r.photo_url || null);
    }
    return map;
  }

  function handle(fn) {
    return async (req, res) => {
      let conn;
      try {
        const userId = await authenticate(req, res);
        if (!userId) return;
        conn = await pool.getConnection();
        await fn(req, res, { userId, conn });
      } catch (err) {
        if (err.status) return res.status(err.status).json({ error: err.message });
        console.error(`${req.method} ${req.path} error:`, err.message);
        res.status(500).json({ error: "Something went wrong. Please try again." });
      } finally {
        if (conn) conn.release();
      }
    };
  }

  app.get("/api/profile", handle(async (req, res, { userId, conn }) => {
    const rows = await conn.query("SELECT * FROM user_profiles WHERE user_id = ?", [userId]);
    const row = rows[0] || { user_id: userId, display_name: "", bio: null, looking_for: null, photo_url: null, is_public: 0, chart_event_id: null };
    let chart = null;
    if (row.chart_event_id) {
      const ev = await conn.query(
        "SELECT event_data, photo_url FROM astro_event_data WHERE event_id = ? AND user_id = ?",
        [row.chart_event_id, userId]
      );
      chart = ev.length ? parseEventData(ev[0].event_data) : null;
      row.event_photo_url = ev.length ? ev[0].photo_url : null;
    }
    res.json({ ...publicProfile(row, chart, { includeChart: false }), chartEventId: chart ? row.chart_event_id : null });
  }));

  app.put("/api/profile", handle(async (req, res, { userId, conn }) => {
    const body = req.body || {};
    const displayName = String(body.displayName ?? "").trim().slice(0, 80);
    const bio = body.bio ? String(body.bio).trim().slice(0, 500) : null;
    const lookingFor = LOOKING_FOR.includes(body.lookingFor) ? body.lookingFor : null;
    const isPublic = body.isPublic ? 1 : 0;
    let chartEventId = body.chartEventId === null || body.chartEventId === undefined || body.chartEventId === ""
      ? null : Number(body.chartEventId);

    if (chartEventId !== null) {
      const own = await conn.query(
        "SELECT event_id FROM astro_event_data WHERE event_id = ? AND user_id = ?",
        [chartEventId, userId]
      );
      if (!own.length) throw httpError(400, "Choose one of your own saved charts.");
    }
    if (isPublic && (!displayName || chartEventId === null)) {
      throw httpError(400, "A public profile needs a display name and your birth chart.");
    }
    if (isPublic) {
      const ev = await conn.query(
        "SELECT event_data FROM astro_event_data WHERE event_id = ? AND user_id = ?", [chartEventId, userId]
      );
      if (!ev.length || !isAdultChart(parseEventData(ev[0].event_data))) {
        throw httpError(403, "Public profiles and Meet are for people 18 and over.");
      }
    }

    await conn.query(
      `INSERT INTO user_profiles (user_id, display_name, bio, looking_for, chart_event_id, is_public)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), bio = VALUES(bio),
         looking_for = VALUES(looking_for), chart_event_id = VALUES(chart_event_id), is_public = VALUES(is_public)`,
      [userId, displayName, bio, lookingFor, chartEventId, isPublic]
    );
    if (!isPublic) await revokeShares(conn, `user:${userId}`);
    res.json({ success: true });
  }));

  app.get("/api/profiles", handle(async (req, res, { userId, conn }) => {
    const lookingFor = LOOKING_FOR.includes(req.query.lookingFor) ? req.query.lookingFor : null;
    const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
    const params = [userId];
    let filter = "";
    if (lookingFor) { filter += " AND p.looking_for = ?"; params.push(lookingFor); }
    if (search) { filter += " AND p.display_name LIKE ?"; params.push(`%${search.replace(/[%_\\]/g, "\\$&")}%`); }
    const rows = await conn.query(
      `SELECT p.*, e.event_data, e.photo_url AS event_photo_url
         FROM user_profiles p
         JOIN astro_event_data e ON e.event_id = p.chart_event_id AND e.user_id = p.user_id
        WHERE p.is_public = 1 AND p.user_id <> ?${filter}
        ORDER BY p.updated_at DESC
        LIMIT 100`,
      params
    );
    res.json(rows
      .map((row) => ({ row, chart: parseEventData(row.event_data) }))
      .filter(({ chart }) => isAdultChart(chart))
      .map(({ row, chart }) => publicProfile(row, chart, { includeChart: false })));
  }));

  app.get("/api/profiles/:userId", handle(async (req, res, { userId, conn }) => {
    const target = String(req.params.userId);
    const rows = await conn.query(
      `SELECT p.*, e.event_data, e.photo_url AS event_photo_url
         FROM user_profiles p
         JOIN astro_event_data e ON e.event_id = p.chart_event_id AND e.user_id = p.user_id
        WHERE p.user_id = ? AND (p.is_public = 1 OR p.user_id = ?)`,
      [target, userId]
    );
    if (!rows.length) throw httpError(404, "That profile isn't available.");
    res.json(publicProfile(rows[0], parseEventData(rows[0].event_data), { includeChart: true }));
  }));

  const quotaMessage = () => httpError(429, "You’ve reached your daily AI question limit. Turn off Use AI to compare from the library.");

  async function checkAiQuota(conn, userId) {
    const rows = await conn.query(
      "SELECT queries_today FROM user_query_stats WHERE user_id = ? AND DATE(last_query_timestamp) = CURRENT_DATE",
      [userId]
    );
    if (Number(rows[0]?.queries_today ?? 0) >= dailyQueryLimit) throw quotaMessage();
  }

  async function chargeAiComparison(conn, userId) {
    await conn.query(
      "INSERT INTO user_query_stats (user_id, queries_today, last_query_timestamp) VALUES (?, 0, NOW()) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)",
      [userId]
    );
    const result = await conn.query(
      `UPDATE user_query_stats
         SET queries_today = IF(DATE(last_query_timestamp) = CURRENT_DATE, queries_today + 1, 1),
             last_query_timestamp = NOW()
       WHERE user_id = ? AND (DATE(last_query_timestamp) <> CURRENT_DATE OR queries_today < ?)`,
      [userId, dailyQueryLimit]
    );
    if (!result.affectedRows) throw quotaMessage();
  }

  async function buildAiReading({ labelA, labelB, chartA, chartB, calculated, relationship }) {
    const groups = FEATURED_POINTS.map(point => ({ point, contacts: featuredContacts(calculated, point) }));
    const selected = new Set(groups.flatMap(({ point, contacts }) => closestContacts(contacts, point)));
    for (const aspect of calculated) {
      if (selected.size === PROMPT_ASPECT_LIMIT) break;
      selected.add(aspect);
    }
    const promptAspects = calculated.filter(aspect => selected.has(aspect));
    const extra = new Set(groups.flatMap(({ contacts }) => contacts.filter(aspect => !selected.has(aspect))));
    const aspects = [...promptAspects, ...extra];
    const ids = new Map(aspects.map((aspect, index) => [aspect, index + 1]));
    const prompt = buildSynastryPrompt({ labelA, labelB, chartA, chartB, aspects: promptAspects, relationship });
    const vertex = await getVertexClient();
    const response = await generateWithRetry(vertex, getVertexGenerateContentUrl(), {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.6,
        // The short structured reading needs far less than the default dynamic thinking budget.
        maxOutputTokens: 2048,
        thinkingConfig: { thinkingBudget: 512 },
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            pros: { type: "ARRAY", items: { type: "STRING" } },
            cons: { type: "ARRAY", items: { type: "STRING" } },
            summary: { type: "STRING" },
          },
          required: ["pros", "cons", "summary"],
        },
      },
    });
    const raw = response.data?.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map((p) => p.text || "").join("").trim();
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch { parsed = null; }
    const summary = (parsed?.summary || (parsed ? "" : raw) || "").trim();
    if (!summary) throw httpError(502, "Gemini didn’t return a reading. Try again or turn off Use AI to compare from the library.");
    const clean = (list) => (Array.isArray(list) ? list : [])
      .map((x) => String(x).replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 4);
    // Save the ordered aspect list so the citation IDs keep the same meaning on reload or share.
    const cite = (text) => text.replace(/\[\[aspect:(\d+)\]\]/gi, (_, id) => {
      const index = Number(id);
      return index >= 1 && index <= promptAspects.length ? `[[aspect:${index}]]` : "";
    });
    const quickPoints = (items) => clean(items).map(cite)
      .filter((text) => /\[\[aspect:\d+\]\]/.test(text));
    const sections = groups.map(({ point, contacts }) =>
      featuredSection(point, contacts, [chartA, chartB], aspect => "[[aspect:" + ids.get(aspect) + "]]"));
    return {
      summary: [cite(summary), ...sections, houseSection({ labelA, labelB, chartA, chartB })].join("\n\n"),
      pros: quickPoints(parsed?.pros),
      cons: quickPoints(parsed?.cons),
      aspects,
      readingSource: "ai",
    };
  }

  app.post("/api/synastry", handle(async (req, res, { userId, conn }) => {
    const { a, b, useAI = false } = req.body || {};
    if (typeof useAI !== "boolean") throw httpError(400, "Invalid AI comparison setting.");
    const relationship = RELATIONSHIPS.includes(req.body?.relationship) ? req.body.relationship : "general";
    const subjectA = await loadSubject(conn, userId, a);
    const subjectB = await loadSubject(conn, userId, b);
    if (subjectA.key === subjectB.key) throw httpError(400, "Choose two different charts.");
    if (!subjectA.chart?.positions || !subjectB.chart?.positions) {
      throw httpError(422, "One of these charts has no planet positions yet.");
    }
    const input = {
      labelA: subjectA.label, labelB: subjectB.label,
      chartA: subjectA.chart, chartB: subjectB.chart,
      calculated: synastryAspects(subjectA.chart, subjectB.chart), relationship,
    };
    if (useAI) await checkAiQuota(conn, userId);
    const { summary, ...prosCons } = useAI ? await buildAiReading(input) : buildComparisonReading(input);

    // Keep the AI charge and saved reading together, including when comparisons run concurrently.
    if (useAI) await conn.beginTransaction();
    let saved;
    try {
      if (useAI) await chargeAiComparison(conn, userId);
      saved = await conn.query(
        `INSERT INTO synastry_summaries (user_id, subject_a, subject_b, label_a, label_b, relationship, summary, pros_cons)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, subjectA.key, subjectB.key, subjectA.label, subjectB.label, relationship, summary,
          JSON.stringify(prosCons)]
      );
      if (useAI) await conn.commit();
    } catch (error) {
      if (useAI) await conn.rollback();
      throw error;
    }
    res.json({
      id: Number(saved.insertId),
      labelA: subjectA.label,
      labelB: subjectB.label,
      relationship,
      summary,
      ...prosCons,
      photoA: subjectA.photoUrl,
      photoB: subjectB.photoUrl,
      subjectA: subjectA.key,
      subjectB: subjectB.key,
      createdAt: new Date().toISOString(),
    });
  }));

  app.get("/api/synastry", handle(async (req, res, { userId, conn }) => {
    const rows = await conn.query(
      `SELECT id, subject_a, subject_b, label_a, label_b, relationship, summary, pros_cons, share_token, created_at
         FROM synastry_summaries WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`,
      [userId]
    );
    const photos = await subjectPhotos(conn, userId, rows.flatMap((r) => [r.subject_a, r.subject_b]));
    res.json(rows.map((r) => {
      let pc = null;
      try { pc = r.pros_cons ? JSON.parse(r.pros_cons) : null; } catch { pc = null; }
      return {
        id: r.id, labelA: r.label_a, labelB: r.label_b, relationship: r.relationship,
        summary: r.summary, createdAt: r.created_at,
        pros: pc?.pros || [], cons: pc?.cons || [],
        aspects: pc?.aspects,
        readingSource: pc?.readingSource,
        photoA: photos.get(r.subject_a) || null, photoB: photos.get(r.subject_b) || null,
        subjectA: r.subject_a, subjectB: r.subject_b, shareToken: r.share_token || null,
      };
    }));
  }));

  app.post("/api/synastry/:id/share", handle(async (req, res, { userId, conn }) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw httpError(400, "Invalid comparison.");
    const rows = await conn.query("SELECT * FROM synastry_summaries WHERE id = ? AND user_id = ?", [id, userId]);
    const row = rows[0];
    if (!row) throw httpError(404, "Comparison not found.");
    if (row.share_token) return res.json({ shareToken: row.share_token });

    const toSubject = (key) => {
      const i = key.indexOf(":");
      return { type: key.slice(0, i), id: key.slice(i + 1) };
    };
    let a, b;
    try {
      a = await loadSubject(conn, userId, toSubject(row.subject_a));
      b = await loadSubject(conn, userId, toSubject(row.subject_b));
    } catch {
      throw httpError(409, "One of these charts is no longer available, so this comparison can't be shared.");
    }
    let pc = null;
    try { pc = row.pros_cons ? JSON.parse(row.pros_cons) : null; } catch { pc = null; }
    const snapshot = {
      labelA: row.label_a, labelB: row.label_b,
      photoA: a.photoUrl || null, photoB: b.photoUrl || null,
      chartA: wheelSnapshot(a.chart), chartB: wheelSnapshot(b.chart),
      pros: pc?.pros || [], cons: pc?.cons || [],
      aspects: pc?.aspects,
      readingSource: pc?.readingSource,
    };
    const token = crypto.randomBytes(12).toString("base64url");
    await conn.query(
      "UPDATE synastry_summaries SET share_token = ?, share_snapshot = ?, shared_at = NOW() WHERE id = ? AND user_id = ?",
      [token, JSON.stringify(snapshot), id, userId]
    );
    res.json({ shareToken: token });
  }));

  app.delete("/api/synastry/:id/share", handle(async (req, res, { userId, conn }) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw httpError(400, "Invalid comparison.");
    const result = await conn.query(
      "UPDATE synastry_summaries SET share_token = NULL, share_snapshot = NULL, shared_at = NULL WHERE id = ? AND user_id = ?",
      [id, userId]
    );
    if (!result.affectedRows) throw httpError(404, "Comparison not found.");
    res.json({ success: true });
  }));

  // Public: no sign-in. Only returns what the owner chose to share.
  app.get("/api/shared/:token", async (req, res) => {
    const token = String(req.params.token || "");
    if (!/^[A-Za-z0-9_-]{8,32}$/.test(token)) return res.status(404).json({ error: "This link isn't valid." });
    let conn;
    try {
      conn = await pool.getConnection();
      const rows = await conn.query(
        "SELECT relationship, summary, share_snapshot, created_at FROM synastry_summaries WHERE share_token = ?",
        [token]
      );
      if (!rows.length || !rows[0].share_snapshot) {
        return res.status(404).json({ error: "This comparison isn't shared anymore." });
      }
      const snap = JSON.parse(rows[0].share_snapshot);
      res.set("Cache-Control", "no-store");
      res.json({ ...snap, relationship: rows[0].relationship, summary: rows[0].summary, createdAt: rows[0].created_at });
    } catch (err) {
      console.error("GET /api/shared error:", err.message);
      res.status(500).json({ error: "Something went wrong. Please try again." });
    } finally {
      if (conn) conn.release();
    }
  });

  app.delete("/api/synastry/:id", handle(async (req, res, { userId, conn }) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw httpError(400, "Invalid comparison.");
    const result = await conn.query("DELETE FROM synastry_summaries WHERE id = ? AND user_id = ?", [id, userId]);
    if (!result.affectedRows) throw httpError(404, "Comparison not found.");
    res.json({ success: true });
  }));

  // Marks one of your saved charts as you, keeping the rest of your profile as it is.
  app.put("/api/profile/me", handle(async (req, res, { userId, conn }) => {
    const raw = req.body?.chartEventId;
    const chartEventId = raw === null || raw === undefined || raw === "" ? null : Number(raw);
    if (chartEventId !== null) {
      const own = await conn.query(
        "SELECT event_id FROM astro_event_data WHERE event_id = ? AND user_id = ?",
        [chartEventId, userId]
      );
      if (!own.length) throw httpError(400, "Choose one of your own saved charts.");
    }
    await conn.query(
      `INSERT INTO user_profiles (user_id, chart_event_id) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE chart_event_id = VALUES(chart_event_id),
         is_public = IF(VALUES(chart_event_id) IS NULL, 0, is_public)`,
      [userId, chartEventId]
    );
    if (chartEventId === null) await revokeShares(conn, `user:${userId}`);
    res.json({ success: true, chartEventId });
  }));

  async function ownedEvent(conn, userId, rawId) {
    const eventId = Number(rawId);
    if (!Number.isInteger(eventId)) throw httpError(400, "Invalid chart.");
    const rows = await conn.query(
      "SELECT event_id, photo_url FROM astro_event_data WHERE event_id = ? AND user_id = ?",
      [eventId, userId]
    );
    if (!rows.length) throw httpError(404, "That saved chart wasn't found.");
    return rows[0];
  }

  app.put(
    "/api/astro-event/:eventId/photo",
    express.raw({ type: () => true, limit: MAX_PHOTO_BYTES }),
    handle(async (req, res, { userId, conn }) => {
      const event = await ownedEvent(conn, userId, req.params.eventId);
      const body = Buffer.isBuffer(req.body) ? req.body : null;
      const type = imageType(body);
      if (!type) throw httpError(400, "Please upload a JPEG, PNG or WebP image.");

      const name = `events/${crypto.randomUUID()}.${type.ext}`;
      const client = await getVertexClient();
      await client.request({
        url: `https://storage.googleapis.com/upload/storage/v1/b/${PHOTOS_BUCKET}/o?uploadType=media&name=${encodeURIComponent(name)}`,
        method: "POST",
        headers: { "Content-Type": type.mime, "Cache-Control": "public, max-age=3600" },
        data: body,
      });
      const photoUrl = PHOTO_PREFIX + name;
      await conn.query("UPDATE astro_event_data SET photo_url = ? WHERE event_id = ? AND user_id = ?", [photoUrl, event.event_id, userId]);
      await deletePhotoByUrl(getVertexClient, event.photo_url);
      res.json({ photoUrl });
    })
  );

  app.delete("/api/astro-event/:eventId/photo", handle(async (req, res, { userId, conn }) => {
    const event = await ownedEvent(conn, userId, req.params.eventId);
    await conn.query("UPDATE astro_event_data SET photo_url = NULL WHERE event_id = ? AND user_id = ?", [event.event_id, userId]);
    await deletePhotoByUrl(getVertexClient, event.photo_url);
    res.json({ success: true });
  }));
}

// Only what the public bi-wheel needs: planet and house longitudes. No birth date, time or place.
function wheelSnapshot(chart) {
  const positions = {};
  for (const [name, p] of Object.entries(chart?.positions || {})) {
    if (typeof p?.longitude === "number") positions[name] = { longitude: p.longitude, speed: typeof p.speed === "number" ? p.speed : 0 };
  }
  // Houses only for charts with a known birth time (not the 12:00 default).
  const known = chartHouses(chart);
  const houses = known ? { cusps: known.cusps, ascendant: known.ascendant, system: known.system } : null;
  return { positions, houses };
}

// Stops public links that show a given subject ("event:<id>" of owner, or "user:<uuid>").
async function revokeShares(conn, subjectKey, ownerId = null) {
  await conn.query(
    `UPDATE synastry_summaries SET share_token = NULL, share_snapshot = NULL, shared_at = NULL
      WHERE share_token IS NOT NULL AND (subject_a = ? OR subject_b = ?)${ownerId ? " AND user_id = ?" : ""}`,
    ownerId ? [subjectKey, subjectKey, ownerId] : [subjectKey, subjectKey]
  );
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

module.exports = { registerSynastryRoutes, deletePhotoByUrl, revokeShares, imageType, synastryAspects, bigThree, signOf, isAdultChart, chartBirthDate };
// Exported for the tests in __tests__/.
module.exports._test = { synastryAspects, wheelSnapshot, bigThree, describeChart, buildSynastryPrompt };
