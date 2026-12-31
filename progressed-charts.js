/**
 * Secondary progressed charts: one day after birth stands for one year of life.
 */
const { DateTime } = require("luxon");

// Saved charts store the birth moment as "yyyy-MM-dd HH:mm:ss UTC", which is not ISO.
function birthMoment(eventData) {
  const text = String(eventData?.meta?.date || "").trim().replace(/\s*UTC$/, "");
  const sql = DateTime.fromSQL(text, { zone: "utc" });
  return sql.isValid ? sql : DateTime.fromISO(text, { zone: "utc" });
}

function progressedMoment(birth, now = DateTime.utc()) {
  return birth.plus({ days: now.diff(birth, "years").years });
}

/**
 * Adds `progressedChart` to each requested chart and returns a note for the AI.
 * Planet positions depend only on the moment, not on a place or time zone, so the birth
 * moment is used as it is, in UTC. Progressed angles and houses are not calculated.
 * @param {Function} chartAt - see server.js
 */
function addProgressedCharts(charts, eventIds, chartAt, now = DateTime.utc()) {
  const wanted = new Set(eventIds.map(String));
  const failed = [];
  let added = 0;
  for (const chart of charts) {
    if (!wanted.has(String(chart.event_id))) continue;
    try {
      const birth = birthMoment(chart.event_data);
      if (!birth.isValid) throw new Error("unreadable birth date");
      const { location, latitude, longitude } = chart.event_data.meta;
      chart.progressedChart = chartAt(
        progressedMoment(birth, now), { location, latitude, longitude }, null, false
      );
      added++;
    } catch (e) {
      console.error(`Progressed chart failed for event ${chart.event_id}:`, e.message);
      failed.push(chart.label || `chart ${chart.event_id}`);
    }
  }
  let note = "";
  if (added) {
    note += `\n\n**Progressed charts:** "progressedChart" in the data holds secondary progressions (a day for a year) for ${now.toFormat("yyyy-MM-dd")}. Its meta.date is the day after birth that stands for now, not a calendar date to quote as current. Progressed Ascendant, Midheaven and houses were not calculated, so do not state them.`;
  }
  if (failed.length) {
    note += `\n\n**Progressed charts unavailable for:** ${failed.join(", ")}. Say so if asked, and do not estimate progressed positions.`;
  }
  return note;
}

module.exports = { addProgressedCharts, birthMoment, progressedMoment };
