// Monthly horoscopes, free for everyone with an account. Written from Pythia's own library, never by an AI,
// and worked out on request, so nothing is stored. Shares its calculation and wording with horoscope-report.js.
const library = require("./horoscope-interpretations");
const houseNames = require("./releasing-interpretations.json").houses;
const { hasKnownTime } = require("./synastry-houses");
const { createVoice, safeName } = require("./releasing-report");
const { createHandler, calculate, prepare, dates, brief, own, does, phrase, httpError, capital, list, MONTHS, readTimeZone, birthDate } = require("./horoscope-report");
const { calendarOf, quickKind } = require("./horoscope-calendar");
const { quick } = library;
const more = require("./monthly-interpretations");

/** What Venus brings to each house, for the part about love. */
const venus = {
  1: "You are easy to like at the moment, and a little care for your appearance goes a long way. Let people come to you.",
  2: "Affection shows itself in practical ways, such as a good meal, a thoughtful gift or simply being reliable. Enjoy nice things within your budget.",
  3: "Flirting happens in messages and small conversations. If you are in a relationship, talk more and assume less.",
  4: "Love is cosiest at home. Cook together, invite someone over, or be gentle with a relative you have been missing.",
  5: "This is one of the most romantic placements there is. Go on the date, plan the evening, and let yourself enjoy being wanted.",
  6: "Small kindnesses count for more than big declarations. Someone you see in your daily routine may turn out to be good company.",
  7: "Relationships are at their sweetest, and it is easier to find the right words. Make peace, make plans or make a proposal.",
  8: "Closeness goes deeper now. Share something you usually keep to yourself with someone who has earned it.",
  9: "Love likes a change of scenery. Someone from another place or background may charm you, and couples do well on a trip.",
  10: "You make a good impression in public, so attraction and work can overlap. Be proud of the person beside you.",
  11: "Friendship is the way in. Accept invitations, and notice which friend you are always happiest to see.",
  12: "Your feelings are private for now. A quiet evening with one person suits you better than a party, and old affection may return in your thoughts.",
};

/** Mercury, for the part about messages and plans. */
const mercury = {
  1: "You express yourself clearly, so introduce yourself, apply and speak first.", 2: "Good time to compare prices, send invoices and ask what something really costs.",
  3: "Your mind is quick and your phone is busy. Write, call and sort out the small things.", 4: "Talk things through at home, and settle the family question that keeps being postponed.",
  5: "Your ideas are playful. Write, draw or tell a story, and don’t edit yourself too early.", 6: "You are good with details. Clear the inbox, book appointments and fix the process that annoys you.",
  7: "The important conversations are one to one. Listen as carefully as you speak.", 8: "Read contracts, debts and shared accounts closely. An honest question gets an honest answer.",
  9: "Study, travel plans and long conversations go well. Ask someone who knows more than you do.", 10: "What you say at work is remembered. Prepare the presentation, and put your proposal in writing.",
  11: "Friends and groups bring useful news. Share your plans and let people help.", 12: "Think before you speak, and keep a notebook. Some thoughts need to stay private a little longer.",
};

const POINT_WEIGHT = { Sun: 5, Moon: 5, ASC: 4, Venus: 4, MC: 3.5, Mars: 3, Mercury: 3, Jupiter: 2, Saturn: 2 };
const PLANET_WEIGHT = { Mars: 1.6, Venus: 1.4, Sun: 1.3, Mercury: 1 };

/** Where a planet is during the month, one sentence per house it visits. */
function visits(chart, planet, first, last, { when }, write, between = " ") {
  const spells = chart.places[planet].filter((s) => s.end >= first && s.start <= last).filter((s, i, all) => !i || s.house !== all[i - 1].house);
  return spells.map((s, i) => (i ? `From ${when.day(s.start)}, ${planet} moves on to ${phrase(s.house)}. ` : `${planet} is ${spells.length > 1 ? "first " : ""}in the part of your chart about ${phrase(s.house)}. `) + write(s.house)).join(between);
}

const shift = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
const daysApart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const quickWeight = (t) => POINT_WEIGHT[t.point] * PLANET_WEIGHT[t.planet] * (t.aspect === "conjunction" ? 1.4 : 1);

/** The two or three days that matter most, always with the best one among them, each explained properly. */
function biggestDays(chart, inMonth, { when, voice }) {
  const moons = chart.moons.filter((m) => inMonth(m.date));
  const all = [
    ...prepare(chart).flatMap((t) => t.exact.filter(inMonth).map((date) => ({ ...t, date, slow: true, score: 10 + t.weight }))),
    ...chart.quick.map((t) => ({ ...t, kind: quickKind(t), score: quickWeight(t) })),
  ].map((t) => ({ ...t, score: t.score + (moons.some((m) => daysApart(m.date, t.date) <= 1) ? 2 : 0) })).sort((a, b) => b.score - a.score);
  const best = all.find((t) => t.kind === "easy"), chosen = best ? [best] : [];
  for (const t of all) {
    if (chosen.length === 3) break;
    if (chosen.every((c) => daysApart(c.date, t.date) >= 3 && c.point !== t.point && c.planet !== t.planet)) chosen.push(t);
  }
  if (!chosen.length) return "No single day stands far above the others this month, so follow the weeks below and choose your own moments.";
  const days = chosen.sort((a, b) => a.date.localeCompare(b.date)).map((t) => {
    const i = t.kind === "easy" ? 0 : 1, place = t.point === t.planet ? "the place it held when you were born" : own(t);
    const a = t.aspect === "opposition" ? "an opposition" : `a ${t.aspect}`, planet = t.planet === "Sun" ? "The Sun" : t.planet;
    const moon = moons.find((m) => daysApart(m.date, t.date) <= 1);
    const friend = chart.quick.find((q) => q.planet !== t.planet && q.point !== t.point && quickKind(q) === t.kind && daysApart(q.date, t.date) <= 1);
    const parts = [
      t.slow ? voice.vary("bigSlow", [`${planet} makes an exact ${t.aspect} to ${place}, which doesn’t happen often.`, `This is the day ${planet} lines up exactly with ${place}, in ${a}.`, `${planet} and ${place.replace("it held", `${planet} held`)} meet in an exact ${t.aspect}.`])
        : voice.vary("bigQuick", [`${planet} makes ${a} to ${place}.`, `${planet} reaches ${place}, in ${a}.`]),
      t.planet === "Sun" && t.point === "Sun" && t.aspect === "conjunction" ? "That makes it your birthday, give or take a day, and the start of your own new year." : "",
      more.arrives[t.planet][i], more.dayUse[t.point][i],
      moon ? voice.vary("bigMoon", [`The ${moon.phase} moon is close by as well, so feelings run higher than usual.`, `With the ${moon.phase} moon so near, other people will be feeling it too.`]) : "",
      friend ? `${friend.planet === "Sun" ? "The Sun" : friend.planet} ${t.kind === "easy" ? "helps too, with a friendly" : "adds to it, with a testing"} contact to ${friend.point === friend.planet ? "its own birth place" : own(friend)} around the same time.` : "",
      t.slow ? voice.vary("bigSlowTime", ["The effect builds for several days beforehand and stays for a week or more afterwards, so you don’t have to do everything at once.", "You can use the whole week around it, because slow planets don’t hurry.", "If the day itself is full, the days on each side carry the same message."])
        : voice.vary("bigQuickTime", [`It passes quickly, so plan for the day itself or the one before.`, `The feeling lasts a day or two at most.`, "By the next day or so it has moved on."]),
    ];
    return `### ${when.day(t.date)}, ${more.dayTitle[t.point][i]}\n\n${parts.filter(Boolean).join(" ")}`;
  });
  return `${best ? `If you remember only one date this month, make it ${when.day(best.date)}.` : "These are days to handle with care, and it helps to know about them in advance."}\n\n${days.join("\n\n")}`;
}

/** What is building after this month. `next` is the following year's chart, so that autumn and winter can look ahead too. */
function lookingAhead(chart, next, last, current, { when }) {
  const charts = [chart, next].filter(Boolean), soon = shift(last, 120), year = shift(last, 365);
  const paragraphs = [];

  const turns = charts.flatMap((c) => c.retrogrades).filter((r, i, all) => all.findIndex((x) => x.planet === r.planet && x.end === r.end) === i)
    .filter((r) => r.end > last && r.start <= shift(last, 75)).sort((a, b) => (a.planet === "Mercury") - (b.planet === "Mercury") || a.start.localeCompare(b.start)).slice(0, 2);
  if (turns.length) paragraphs.push(turns.map((r) => {
    const [during, after] = more.turning[r.planet];
    return `${r.start <= last ? `${r.planet} stays retrograde until ${when.day(r.end)}.` : `${r.planet} will be retrograde from ${when.day(r.start)} to ${when.day(r.end)}.`} ${during} Once ${r.planet} moves forward again, ${after}. You will notice it most in ${phrase(r.house)}.`;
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
  if (move) paragraphs.push(`Further ahead, Jupiter, the planet of growth, moves on to ${phrase(move.house)} on ${when.day(move.start)}. ${library.houses[move.house].Jupiter}`);
  return paragraphs.join("\n\n") || "The next few months look calm, with no large change on the way. It is a good time to keep going with what already works.";
}

/** Money and work: whatever passes through those houses this month, in order of date. */
function moneyAndWork(chart, first, last, { when, voice }) {
  const rows = ["Sun", "Mercury", "Venus", "Mars"].flatMap((planet) => chart.places[planet]
    .filter((s) => more.work[s.house] && s.end >= first && s.start <= last)
    .map((s) => ({ planet, ...s, from: s.start > first ? s.start : first })))
    .filter((s, i, all) => all.findIndex((x) => x.planet === s.planet && x.house === s.house) === i)
    .sort((a, b) => a.from.localeCompare(b.from));
  if (!rows.length) return more.quietWork;
  return rows.map((s) => {
    const time = s.start > first ? `from ${when.day(s.start)}` : s.end < last ? `until ${when.day(s.end)}` : "all month";
    const planet = s.planet === "Sun" ? "the Sun" : s.planet, text = more.work[s.house][s.planet];
    return voice.vary("work", [`${capital(time)}, ${planet} is moving through ${phrase(s.house)}, and ${text}`, `With ${planet} in ${phrase(s.house)} ${time}, ${text}`]);
  }).join(" ");
}

/** The new and full moons, with something to begin or to look at. */
function moonsOf(chart, inMonth, { when, voice }) {
  return chart.moons.filter((m) => inMonth(m.date)).map((m) => {
    const e = chart.eclipses.find((x) => x.date === m.date), isNew = m.phase === "new";
    const what = e ? `${capital(e.kind)} ${e.body} eclipse` : `${capital(m.phase)} moon`;
    const meaning = e ? "An eclipse is a new or full moon with extra force, so its effects can take months to unfold."
      : isNew ? "A new moon is the start of a cycle and a natural time to begin." : "A full moon is the high point of a cycle, when things show themselves.";
    const told = voice.told.has(meaning) ? "" : `${meaning} `;
    voice.told.add(meaning);
    const lasts = e ? voice.vary("eclipseLasts", [`The days around ${when.day(m.date)} show you the theme, and the story carries on for about six months.`, `Watch the week around ${when.day(m.date)} for the first signs, and give the rest about half a year.`])
      : isNew ? voice.vary("newLasts", [`You have about ten days to make that start. The moon is growing until the full moon, and the time up to ${when.day(shift(m.date, 10))} is the strongest.`, `The best time to act on it runs from ${when.day(m.date)} to about ${when.day(shift(m.date, 10))}.`])
        : voice.vary("fullLasts", [`You may sense it from about ${when.day(shift(m.date, -2))}, and it settles by about ${when.day(shift(m.date, 5))}.`, `Its effect is strongest for two days on either side and has mostly faded by ${when.day(shift(m.date, 5))}.`]);
    return `### ${what} in ${m.sign}, ${when.day(m.date)}\n\nThis one falls in the part of your chart about ${phrase(m.house)}. ${told}${isNew ? more.newMoon[m.house] : more.fullMoon[m.house]} ${lasts}`;
  }).join("\n\n");
}

/** The days that suit something in particular, and the ones to take gently. */
function bestDays(chart, title) {
  const easy = chart.quick.filter((t) => quickKind(t) === "easy"), hard = chart.quick.filter((t) => quickKind(t) === "hard");
  const days = (rows, most) => [...new Set(rows.map((t) => Number(t.date.slice(8))))].sort((a, b) => a - b).slice(0, most);
  const good = [
    ["Love and good company", (t) => t.planet === "Venus" || t.point === "Venus"],
    ["Conversations, messages and paperwork", (t) => t.planet === "Mercury" || t.point === "Mercury"],
    ["Work and being noticed", (t) => t.point === "MC" || (t.planet === "Sun" && ["Sun", "Saturn", "Jupiter"].includes(t.point))],
    ["Energy and courage", (t) => t.planet === "Mars" || t.point === "Mars"],
    ["Home, family and feelings", (t) => t.point === "Moon"],
  ].map(([label, fits]) => [label, days(easy.filter(fits), 5)]);
  const taken = new Set(good.flatMap(([, d]) => d));
  const strain = days(hard.filter((t) => t.planet === "Mars" || t.point === "Mars" || ["Sun", "Moon", "Saturn"].includes(t.point)), 31).filter((d) => !taken.has(d)).slice(0, 5);
  const rows = [...good, ["Take it gently", strain]].filter(([, d]) => d.length).map(([label, d]) => `- **${label}:** ${title} ${list(d.map(String))}.`);
  return rows.length ? rows.join("\n") : "No day stands out this month, so choose the ones that suit you.";
}

function monthlyReport(name, chart, month, nextYear) {
  const year = Number(month.slice(0, 4)), title = MONTHS[Number(month.slice(5)) - 1];
  const days = new Date(Date.UTC(year, Number(month.slice(5)), 0)).getUTCDate();
  const iso = (d) => `${month}-${String(d).padStart(2, "0")}`;
  const first = iso(1), last = iso(days);
  const ctx = { when: dates(year), voice: createVoice() }, { when, voice } = ctx;
  const inMonth = (date) => date.startsWith(month);

  // The slow influences under way this month, strongest first; one that peaks this month comes before one that doesn't.
  const slow = prepare(chart).map((t) => ({ ...t, now: t.windows.find(([a, b]) => a <= last && b >= first), peaks: t.exact.filter(inMonth) }))
    .filter((t) => t.now).sort((a, b) => b.weight * (b.peaks.length ? 2 : 1) - a.weight * (a.peaks.length ? 2 : 1)).slice(0, 5);
  const mood = slow.reduce((sum, t) => sum + (t.kind === "easy" ? t.weight : -t.weight), 0);

  const sun = chart.places.Sun.find((s) => s.start <= iso(10) && s.end >= iso(10)), next = chart.places.Sun[chart.places.Sun.indexOf(sun) + 1];
  const glance = [`${library.houses[sun.house].sun}${next && inMonth(next.start) ? ` From ${when.day(next.start)}, attention turns to ${phrase(next.house)}.` : ""}`];
  glance.push(!slow.length ? "Nothing slow or heavy is pressing on your chart, so you set the pace this month."
    : mood > 6 ? "The longer influences on your chart are friendly, so this is a good month to ask for something or to begin it."
      : mood < -6 ? "The longer influences on your chart ask for patience, so keep your plans realistic and leave room to rest."
        : "The longer influences on your chart are mixed. Some doors open easily and others need a second try.");

  const theme = chart.profections.find((p) => p.start <= last && p.end >= first && p.end >= last) || chart.profections.at(-1);
  const turns = inMonth(chart.birthday);
  glance.push(`${turns ? `On your birthday, ${when.day(chart.birthday)}, the theme of your whole year changes to` : "All of this sits inside the theme of your whole year, which is"} ${phrase(theme.house)}. ${library.rulers[theme.ruler].replace(" is in charge", " looks after that year")}`);

  const why = (t) => {
    const place = t.point === t.planet ? `the place ${t.planet} held when you were born` : own(t);
    if (voice.told.has(t.aspect)) return voice.vary("why", [`The astrology behind it is ${t.planet} in ${t.aspect} to ${place}.`, `It comes from a ${t.aspect} between ${t.planet} and ${place}.`]);
    voice.told.add(t.aspect);
    return `Astrologers call this ${t.planet} in ${t.aspect} to ${place}, ${more.angles[t.aspect]}.`;
  };
  const lasting = (t) => {
    const [a, b] = t.now;
    const span = a >= first && b <= last ? when.window([a, b]) : a >= first ? `from ${when.day(a)} until ${when.day(b)}` : b <= last ? `until ${when.day(b)}` : `all month and lasts until ${when.day(b)}`;
    return `This is active ${span}${t.peaks.length ? `. It is strongest around ${list(t.peaks.map(when.day))}` : ""}.`;
  };
  const shaping = slow.length ? slow.map((t) => `### ${does(t, voice)}\n\n${lasting(t)} ${library.transits[t.planet][t.point][t.kind]} ${why(t)}`).join("\n\n")
    : "No slow planet makes a strong contact with your birth chart this month. The days belong to smaller, quicker influences, which you’ll find week by week below.";

  const retro = chart.retrogrades.filter((r) => r.start <= last && r.end >= first)
    .map((r) => `${r.planet} is retrograde ${r.start < first ? "" : `from ${when.day(r.start)} `}until ${when.day(r.end)}. ${library.retrogrades[r.planet][0]}`);
  const about = (planet) => retro.filter((x) => x.startsWith(planet)).map((x) => ` ${x}`).join("");

  // Four weeks, the last one running to the end of the month.
  const weeks = [[1, 7], [8, 14], [15, 21], [22, days]].map(([a, b]) => {
    const inWeek = (date) => date >= iso(a) && date <= iso(b);
    const rows = [];
    for (const e of chart.eclipses.filter((x) => inWeek(x.date))) rows.push({ date: e.date, text: `The ${e.kind} ${e.body} eclipse on ${when.day(e.date)} draws attention to ${phrase(e.house)}${e.touches.length ? ", and it touches your own chart, so you are likely to notice it" : ""}. ${e.kind === "penumbral" ? "It is a faint one, felt as a change of mood more than an event." : e.body === "solar" ? "Something new can begin here." : "Something can come to a head here."}` });
    for (const m of chart.moons.filter((x) => inWeek(x.date) && !chart.eclipses.some((e) => e.date === x.date))) rows.push({ date: m.date, text: m.phase === "new"
      ? `The new moon on ${when.day(m.date)} is a good moment to ${library.houses[m.house].new}.` : `The full moon on ${when.day(m.date)} ${library.houses[m.house].full}.` });
    const seen = new Map();
    const best = chart.quick.filter((t) => inWeek(t.date)).map((t) => ({ ...t, w: quickWeight(t) })).sort((x, y) => y.w - x.w)
      .filter((t) => { const n = seen.get(t.planet) || 0; seen.set(t.planet, n + 1); return n < 2; }).slice(0, 4);
    for (const t of best) {
      const text = quick[t.planet][t.point][quickKind(t) === "easy" ? 0 : 1], place = t.point === t.planet ? `its own place in your birth chart` : own(t);
      const planet = t.planet === "Sun" ? "the Sun" : t.planet;
      const tip = more.tips[t.planet][t.point][quickKind(t) === "easy" ? 0 : 1], advice = voice.told.has(tip) ? "" : ` ${tip}`;
      voice.told.add(tip);
      rows.push({ date: t.date, text: voice.vary("quick", [`Around ${when.day(t.date)}, ${text}, as ${planet} reaches ${place}.`, `${capital(planet)} meets ${place} around ${when.day(t.date)}, and ${text}.`, `With ${planet} at ${place}, ${text} around ${when.day(t.date)}.`]) + advice });
    }
    rows.sort((x, y) => x.date.localeCompare(y.date));
    return `### ${title} ${a} to ${b}\n\n${rows.length ? rows.map((r) => r.text).join(" ") : "A quiet week. Use it to catch up, or to rest."}`;
  });

  const circle = [
    ...chart.moons.filter((x) => inMonth(x.date)).map((m) => { const e = chart.eclipses.find((x) => x.date === m.date); return { date: m.date, text: e ? `${capital(e.kind)} ${e.body} eclipse, about ${phrase(e.house)}` : `${capital(m.phase)} moon in ${m.sign}, about ${phrase(m.house)}` }; }),
    ...slow.flatMap((t) => t.peaks.map((date) => ({ date, text: capital(brief(t)) }))),
    ...chart.retrogrades.flatMap((r) => [[r.start, "turns retrograde"], [r.end, "turns direct"]].filter(([d]) => inMonth(d)).map(([date, w]) => ({ date, text: `${r.planet} ${w}` }))),
  ].sort((a, b) => a.date.localeCompare(b.date)).map((r) => `- **${when.day(r.date)}:** ${r.text}.`);

  return [
    `## ${title} at a glance\n\n${name}, here is your month. ${glance.join(" ")}`,
    `## Your biggest days\n\n${biggestDays(chart, inMonth, ctx)}`,
    `## What is shaping your month\n\n${shaping}`,
    `## Love and company\n\n${visits(chart, "Venus", first, last, ctx, (h) => `${venus[h]} ${more.love[h]}`, "\n\n")}${about("Venus")}`,
    `## Energy and drive\n\n${visits(chart, "Mars", first, last, ctx, (h) => `${capital(library.houses[h].Mars)}. ${more.drive[h]}`)}${about("Mars")}`,
    `## Money and work\n\n${moneyAndWork(chart, first, last, ctx)}`,
    `## Messages and plans\n\n${visits(chart, "Mercury", first, last, ctx, (h) => mercury[h])}${about("Mercury")}`,
    `## The new and full moons\n\n${moonsOf(chart, inMonth, ctx)}`,
    `## Week by week\n\n${weeks.join("\n\n")}`,
    `## Good days and gentle days\n\n${bestDays(chart, title)}`,
    `## Looking ahead\n\n${lookingAhead(chart, nextYear, last, slow, ctx)}`,
    `## Dates to circle\n\n${circle.join("\n")}\n\nA horoscope describes tendencies and good moments, not fixed events. What you do with them is up to you.`,
  ].join("\n\n");
}

/** This month and the next one, by the reader's own calendar. */
function monthsOnOffer(timeZone, now = new Date()) {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).format(now).split("-").map(Number);
  return [`${y}-${String(m).padStart(2, "0")}`, m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`];
}

function registerMonthlyHoroscopeRoutes(app, { pool, supabase, now = () => new Date() }) {
  const handle = createHandler({ pool, supabase });

  app.get("/api/horoscopes/month", handle(async (req, res, { userId, conn }) => {
    const eventId = Number(req.query.eventId), timeZone = readTimeZone(req.query.timeZone);
    if (!Number.isInteger(eventId)) throw httpError(400, "Choose one of your saved charts.");
    const months = monthsOnOffer(timeZone, now()), month = req.query.month || months[0];
    if (!months.includes(month)) throw httpError(400, "Monthly horoscopes cover this month and the next one.");
    const [event] = await conn.query("SELECT event_id, label, event_data FROM astro_event_data WHERE event_id = ? AND user_id = ?", [eventId, userId]);
    if (!event) throw httpError(404, "That saved chart wasn’t found.");
    let natal = event.event_data;
    if (typeof natal === "string") { try { natal = JSON.parse(natal); } catch { natal = null; } }
    const at = String(natal?.meta?.date || "").match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/);
    if (!at) throw httpError(422, "This chart is missing its birth date. Save it again, then try once more.");
    const utc = `${at[1]}T${at[2]}`, born = birthDate(natal, utc);
    if (born.slice(0, 7) > month) throw httpError(400, "This chart begins after that month.");
    const { latitude: lat, longitude: lng } = natal.meta;
    // Without a birth time or place the houses are counted from the Sun's sign, as in a newspaper horoscope.
    const timeKnown = hasKnownTime(natal) && Number.isFinite(lat) && Number.isFinite(lng);
    const person = { utc, born, lat: timeKnown ? lat : 0, lng: timeKnown ? lng : 0, timeKnown, timeZone }, year = Number(month.slice(0, 4));
    const [chart, next] = await Promise.all([calculate({ ...person, year, quick: month }), calculate({ ...person, year: year + 1 })]);
    res.json({ eventId, label: event.label, month, title: `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`, timeKnown, sunSign: chart.natal.Sun.sign, calendar: calendarOf(chart, month), summary: monthlyReport(safeName(event.label), chart, month, next) });
  }));
}

module.exports = { registerMonthlyHoroscopeRoutes, monthlyReport, monthsOnOffer, texts: { venus, mercury, quick } };
