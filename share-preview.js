// Link previews for shared comparisons (iMessage, WhatsApp, Slack, social sites).
//
// Apache sends https://pythia-astrology.com/s/<token> here instead of straight to the SPA:
//   GET /api/share-page/:token          the site's index.html with Open Graph tags filled in
//   GET /api/shared/:token/image.jpg    1200x630 preview: both photos and names
// People still get the normal page; the SPA takes over as usual.

const fs = require("fs");
const sharp = require("sharp");

const INDEX_HTML = process.env.SITE_INDEX_HTML || "/var/www/pythia-astrology/index.html";
const SITE_URL = (process.env.SITE_URL || "https://pythia-astrology.com").replace(/\/$/, "");
const PUBLIC_API_URL = (process.env.PUBLIC_API_URL || "https://dominique.cc/astrology/api").replace(/\/$/, "");
const TOKEN_RE = /^[A-Za-z0-9_-]{8,32}$/;
const W = 1200, H = 630, PHOTO = 300;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => (String(s || "").length > n ? String(s).slice(0, n - 1).trimEnd() + "…" : String(s || ""));

let indexCache = { mtimeMs: 0, html: "" };
function readIndex() {
  const stat = fs.statSync(INDEX_HTML);
  if (stat.mtimeMs !== indexCache.mtimeMs) indexCache = { mtimeMs: stat.mtimeMs, html: fs.readFileSync(INDEX_HTML, "utf8") };
  return indexCache.html;
}

async function loadSnapshot(pool, token) {
  if (!TOKEN_RE.test(token)) return null;
  let conn;
  try {
    conn = await pool.getConnection();
    const rows = await conn.query("SELECT share_snapshot FROM synastry_summaries WHERE share_token = ?", [token]);
    return rows[0]?.share_snapshot ? JSON.parse(rows[0].share_snapshot) : null;
  } finally {
    if (conn) conn.release();
  }
}

// A round photo, or a round initial when there's no photo (or it can't be fetched).
async function roundPhoto(url, label, color) {
  const mask = Buffer.from(`<svg width="${PHOTO}" height="${PHOTO}"><circle cx="${PHOTO / 2}" cy="${PHOTO / 2}" r="${PHOTO / 2}"/></svg>`);
  if (typeof url === "string" && url.startsWith("https://storage.googleapis.com/")) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        return await sharp(buf).resize(PHOTO, PHOTO, { fit: "cover", position: "attention" })
          .composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
      }
    } catch { /* fall through to initial */ }
  }
  const initial = esc((String(label || "?").trim()[0] || "?").toUpperCase());
  return sharp(Buffer.from(
    `<svg width="${PHOTO}" height="${PHOTO}"><circle cx="150" cy="150" r="150" fill="#3730a3"/>
     <text x="150" y="150" font-family="Liberation Sans, FreeSans" font-size="140" font-weight="bold" fill="${color}"
       text-anchor="middle" dominant-baseline="central">${initial}</text></svg>`)).png().toBuffer();
}

async function renderImage(snap) {
  const a = clip(snap.labelA, 26), b = clip(snap.labelB, 26);
  const leftX = 150, rightX = W - 150 - PHOTO, top = 120;
  const star = (cx, cy, r) => `M${cx},${cy - r} Q${cx},${cy} ${cx + r},${cy} Q${cx},${cy} ${cx},${cy + r} Q${cx},${cy} ${cx - r},${cy} Q${cx},${cy} ${cx},${cy - r} Z`;
  const bg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#111827"/><stop offset="1" stop-color="#312e81"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <text x="${W / 2}" y="72" font-family="Liberation Serif, FreeSerif" font-size="40" font-weight="bold" fill="#e0e7ff" text-anchor="middle" letter-spacing="4">PYTHIA · SYNASTRY</text>
    <circle cx="${leftX + PHOTO / 2}" cy="${top + PHOTO / 2}" r="${PHOTO / 2 + 8}" fill="none" stroke="#a5b4fc" stroke-width="6"/>
    <circle cx="${rightX + PHOTO / 2}" cy="${top + PHOTO / 2}" r="${PHOTO / 2 + 8}" fill="none" stroke="#f9a8d4" stroke-width="6"/>
    <path d="${star(W / 2, top + PHOTO / 2, 46)}" fill="#fde68a"/>
    <text x="${leftX + PHOTO / 2}" y="${top + PHOTO + 70}" font-family="Liberation Sans, FreeSans" font-size="42" font-weight="bold" fill="#ffffff" text-anchor="middle">${esc(a)}</text>
    <text x="${rightX + PHOTO / 2}" y="${top + PHOTO + 70}" font-family="Liberation Sans, FreeSans" font-size="42" font-weight="bold" fill="#ffffff" text-anchor="middle">${esc(b)}</text>
  </svg>`);
  const [pa, pb] = await Promise.all([roundPhoto(snap.photoA, snap.labelA, "#a5b4fc"), roundPhoto(snap.photoB, snap.labelB, "#f9a8d4")]);
  // JPEG keeps it well under the ~300 KB some apps (WhatsApp) accept for previews.
  return sharp(bg).composite([{ input: pa, left: leftX, top }, { input: pb, left: rightX, top }]).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
}

function metaTags(token, snap) {
  const title = `${clip(snap.labelA, 40)} ✦ ${clip(snap.labelB, 40)} · Pythia synastry`;
  const pro = snap.pros?.[0], con = snap.cons?.[0];
  const description = pro && con ? `${pro} ${con}` : `See how ${snap.labelA} and ${snap.labelB}'s birth charts compare.`;
  const image = `${PUBLIC_API_URL}/shared/${token}/image.jpg`;
  const url = `${SITE_URL}/s/${token}`;
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}"/>`,
    `<meta name="robots" content="noindex"/>`,
    `<meta property="og:type" content="website"/>`,
    `<meta property="og:site_name" content="Pythia"/>`,
    `<meta property="og:title" content="${esc(title)}"/>`,
    `<meta property="og:description" content="${esc(description)}"/>`,
    `<meta property="og:url" content="${esc(url)}"/>`,
    `<meta property="og:image" content="${esc(image)}"/>`,
    `<meta property="og:image:type" content="image/jpeg"/>`,
    `<meta property="og:image:width" content="${W}"/>`,
    `<meta property="og:image:height" content="${H}"/>`,
    `<meta property="og:image:alt" content="${esc(`${snap.labelA} and ${snap.labelB}`)}"/>`,
    `<meta name="twitter:card" content="summary_large_image"/>`,
    `<meta name="twitter:title" content="${esc(title)}"/>`,
    `<meta name="twitter:description" content="${esc(description)}"/>`,
    `<meta name="twitter:image" content="${esc(image)}"/>`,
  ].join("");
}

function registerSharePreview(app, { pool }) {
  app.get("/api/share-page/:token", async (req, res) => {
    let html;
    try { html = readIndex(); } catch (err) {
      console.error("share-page: can't read index.html:", err.message);
      return res.status(500).send("Pythia is unavailable right now.");
    }
    res.set("Content-Type", "text/html; charset=utf-8");
    res.set("Cache-Control", "no-cache");
    try {
      const token = String(req.params.token || "");
      const snap = await loadSnapshot(pool, token);
      if (!snap) return res.status(404).send(html);
      res.send(html.replace("<head>", `<head>${metaTags(token, snap)}`));
    } catch (err) {
      console.error("share-page error:", err.message);
      res.send(html);
    }
  });

  app.get("/api/shared/:token/image.jpg", async (req, res) => {
    try {
      const snap = await loadSnapshot(pool, String(req.params.token || ""));
      if (!snap) return res.status(404).end();
      const png = await renderImage(snap);
      res.set("Content-Type", "image/jpeg");
      res.set("Cache-Control", "public, max-age=600");
      res.send(png);
    } catch (err) {
      console.error("share image error:", err.message);
      res.status(500).end();
    }
  });
}

module.exports = { registerSharePreview, metaTags, renderImage };
