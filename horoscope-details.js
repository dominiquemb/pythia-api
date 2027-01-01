// The detailed parts that the monthly and yearly horoscopes share.
const library = require("./horoscope-interpretations");
const more = require("./monthly-interpretations");
const extra = require("./horoscope-seekers");
const { phrase, prepare, brief, own, does, quickKind, list } = require("./horoscope-base");

const POINT_WEIGHT = { Sun: 5, Moon: 5, ASC: 4, Venus: 4, MC: 3.5, Mars: 3, Mercury: 3, Jupiter: 2, Saturn: 2 };
const PLANET_WEIGHT = { Mars: 1.6, Venus: 1.4, Sun: 1.3, Mercury: 1 };
const isSeeker = (t) => extra.SEEKERS.includes(t.planet);

/** A sentence the first time it is used in a report, and nothing after that. */
function once(voice, text) {
  if (voice.told.has(text)) return "";
  voice.told.add(text);
  return text;
}

/** The astrology behind an influence, with each kind of angle explained the first time it comes up. */
function why(t, voice) {
  const place = t.point === t.planet ? "the place it held when you were born" : own(t);
  if (voice.told.has(t.aspect)) return voice.vary("why", [`The astrology behind it is ${t.planet} in ${t.aspect} to ${place}.`, `It comes from ${t.aspect === "opposition" ? "an" : "a"} ${t.aspect} between ${t.planet} and ${place}.`]);
  voice.told.add(t.aspect);
  return `Astrologers call this ${t.planet} in ${t.aspect} to ${place}, ${more.angles[t.aspect]}.`;
}

/** Chiron, the North Node and Lilith: what each one is, where it is travelling, and its contacts between two dates. */
function seekers(chart, first, last, { when, voice }, lasting, most) {
  const all = prepare(chart).filter((t) => t.windows.some(([a, b]) => a <= last && b >= first));
  return extra.SEEKERS.map((body) => {
    const [title, meaning] = extra.about[body];
    const spells = chart.places[body].filter((s) => s.end >= first && s.start <= last).filter((s, i, rows) => !i || s.house !== rows[i - 1].house);
    const where = spells.map((s, i) => `${i ? `From ${when.day(s.start)} it moves on to ${phrase(s.house)}` : `${spells.length > 1 ? "At first it" : "It"} is travelling through the part of your chart about ${phrase(s.house)}`}, where ${extra.places[body][s.house]}.`).join(" ");
    const contacts = all.filter((t) => t.planet === body).slice(0, most).sort((a, b) => a.windows[0][0].localeCompare(b.windows[0][0]))
      .map((t) => `${does(t, voice)}. ${lasting(t)} ${extra.transits[body][t.point][t.kind]} ${why(t, voice)}`);
    if (!contacts.length) contacts.push(voice.vary("still", [`${body} doesn’t touch your birth chart closely in this time, so it stays in the background.`, `There is no close contact between ${body} and your birth chart at the moment.`, `${body} is quiet for you just now, with no close contact to report.`]));
    return `### ${title}\n\n${[`${meaning} ${where}`, ...contacts].join("\n\n")}`;
  }).join("\n\n");
}

const shift = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
const daysApart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const quickWeight = (t) => POINT_WEIGHT[t.point] * PLANET_WEIGHT[t.planet] * (t.aspect === "conjunction" ? 1.4 : 1);

/** The days that matter most, always with the best one among them, each explained properly. */
function biggestDays(chart, inPeriod, ctx, { count = 3, gap = 3, perPlanet = 1, maxHard = count, period = "month" } = {}) {
  const { when, voice } = ctx;
  const moons = chart.moons.filter((m) => inPeriod(m.date));
  const all = [
    ...prepare(chart).flatMap((t) => t.exact.filter(inPeriod).map((date) => ({ ...t, date, slow: true, score: 10 + t.weight }))),
    ...chart.quick.map((t) => ({ ...t, kind: quickKind(t), score: quickWeight(t) })),
  ].map((t) => ({ ...t, score: t.score + (moons.some((m) => daysApart(m.date, t.date) <= 1) ? 2 : 0) })).sort((a, b) => b.score - a.score);
  const best = all.find((t) => t.kind === "easy"), chosen = best ? [best] : [];
  const number = (test) => chosen.filter(test).length;
  for (const t of all) {
    if (chosen.length === count) break;
    if (t.kind === "hard" && number((c) => c.kind === "hard") >= maxHard) continue;
    if (number((c) => c.planet === t.planet) < perPlanet && chosen.every((c) => daysApart(c.date, t.date) >= gap && c.point !== t.point)) chosen.push(t);
  }
  if (!chosen.length) return `No single day stands far above the others this ${period}, so follow the calendar and choose your own moments.`;
  const days = chosen.sort((a, b) => a.date.localeCompare(b.date)).map((t) => {
    const i = t.kind === "easy" ? 0 : 1, place = t.point === t.planet ? "the place it held when you were born" : own(t);
    const a = t.aspect === "opposition" ? "an opposition" : `a ${t.aspect}`, planet = t.planet === "Sun" ? "The Sun" : t.planet;
    const moon = moons.find((m) => daysApart(m.date, t.date) <= 1);
    const friend = chart.quick.find((q) => q.planet !== t.planet && q.point !== t.point && quickKind(q) === t.kind && daysApart(q.date, t.date) <= 1);
    const parts = [
      t.slow ? voice.vary("bigSlow", [`${planet} makes an exact ${t.aspect} to ${place}, which doesn’t happen often.`, `This is the day ${planet} lines up exactly with ${place}, in ${a}.`, `${planet} and ${place.replace("it held", `${planet} held`)} meet in an exact ${t.aspect}.`])
        : voice.vary("bigQuick", [`${planet} makes ${a} to ${place}.`, `${planet} reaches ${place}, in ${a}.`]),
      t.planet === "Sun" && t.point === "Sun" && t.aspect === "conjunction" ? "That makes it your birthday, give or take a day, and the start of your own new year." : "",
      once(voice, more.arrives[t.planet][i]), more.dayUse[t.point][i],
      moon ? once(voice, voice.vary("bigMoon", [`The ${moon.phase} moon is close by as well, so feelings run higher than usual.`, `With the ${moon.phase} moon so near, other people will be feeling it too.`])) : "",
      friend ? `${friend.planet === "Sun" ? "The Sun" : friend.planet} ${t.kind === "easy" ? "helps too, with a friendly" : "adds to it, with a testing"} contact to ${friend.point === friend.planet ? "its own birth place" : own(friend)} around the same time.` : "",
      once(voice, t.slow ? voice.vary("bigSlowTime", ["The effect builds for several days beforehand and stays for a week or more afterwards, so you don’t have to do everything at once.", "You can use the whole week around it, because slow planets don’t hurry.", "If the day itself is full, the days on each side carry the same message."])
        : voice.vary("bigQuickTime", [`It passes quickly, so plan for the day itself or the one before.`, `The feeling lasts a day or two at most.`, "By the next day or so it has moved on."])),
    ];
    return `### ${when.day(t.date)}, ${more.dayTitle[t.point][i]}\n\n${parts.filter(Boolean).join(" ")}`;
  });
  return `${best ? `If you remember only one date this ${period}, make it ${when.day(best.date)}.` : "These are days to handle with care, and it helps to know about them in advance."}\n\n${days.join("\n\n")}`;
}

/** What is building after this month. `next` is the following year's chart, so that autumn and winter can look ahead too. */
function lookingAhead(chart, next, last, current, { when, voice }, days = 120) {
  const charts = [chart, next].filter(Boolean), soon = shift(last, days), year = shift(last, 365);
  const paragraphs = [];

  const turns = charts.flatMap((c) => c.retrogrades).filter((r, i, all) => all.findIndex((x) => x.planet === r.planet && x.end === r.end) === i)
    .filter((r) => r.end > last && r.start <= shift(last, 75)).sort((a, b) => (a.planet === "Mercury") - (b.planet === "Mercury") || a.start.localeCompare(b.start)).slice(0, 2);
  if (turns.length) paragraphs.push(turns.map((r) => {
    const [during, after] = more.turning[r.planet];
    return `${r.start <= last ? `${r.planet} stays retrograde until ${when.day(r.end)}.` : `${r.planet} will be retrograde from ${when.day(r.start)} to ${when.day(r.end)}.`} ${[once(voice, during), once(voice, `Once ${r.planet} moves forward again, ${after}.`)].filter(Boolean).join(" ")} You will notice it most in ${phrase(r.house)}.`.replace(/  +/g, " ");
  }).join("\n\n"));

  const known = new Set(current.map((t) => `${t.planet}${t.point}${t.aspect}`)), points = new Set();
  const coming = charts.flatMap((c) => prepare(c).flatMap((t) => t.exact.filter((d) => d > last && d <= soon).map((date) => ({ ...t, date }))))
    .filter((t) => !known.has(`${t.planet}${t.point}${t.aspect}`)).sort((a, b) => b.weight - a.weight);
  const pick = (kind) => { const t = coming.find((x) => x.kind === kind && !points.has(x.point)); if (t) points.add(t.point); return t; };
  const easy = pick("easy"), hard = pick("hard");
  const eclipse = charts.flatMap((c) => c.eclipses).find((e) => e.date > last && e.date <= shift(last, 185) && e.kind !== "penumbral");
  const lines = [
    eclipse && { date: eclipse.date, text: `The next eclipse worth noting, on ${when.day(eclipse.date)}, turns attention to ${phrase(eclipse.house)}, so tidy up loose ends there before it arrives.` },
    easy && { date: easy.date, text: `Something good is building for ${when.day(easy.date)}, when ${easy.planet} makes a helpful ${easy.aspect} to ${easy.point === easy.planet ? "its own birth place" : own(easy)}. Around then, ${brief(easy)}.` },
    hard && { date: hard.date, text: `Leave yourself some room around ${when.day(hard.date)}, when ${hard.planet} makes a more demanding ${hard.aspect} to ${hard.point === hard.planet ? "its own birth place" : own(hard)}. At that point, ${brief(hard)}.` },
  ].filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  if (lines.length) paragraphs.push(lines.map((l) => l.text).join(" "));

  // The next part of life Jupiter moves on to, ignoring the break between the two calendar years.
  const path = charts.flatMap((c) => c.places.Jupiter), now = path.filter((s) => s.start <= last).at(-1);
  const move = path.find((s) => s.start > last && s.start <= year && s.house !== now.house);
  if (move) paragraphs.push(`Further ahead, Jupiter, the planet of growth, moves on to ${phrase(move.house)} on ${when.day(move.start)}. ${once(voice, library.houses[move.house].Jupiter)}`.trim());
  return paragraphs.join("\n\n") || "The next few months look calm, with no large change on the way. It is a good time to keep going with what already works.";
}

module.exports = { isSeeker, once, why, seekers, biggestDays, lookingAhead, shift, daysApart, quickWeight };
