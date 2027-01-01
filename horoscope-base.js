// What the monthly and yearly horoscopes share: the calculation, dates and small pieces of wording.
const { spawn } = require("node:child_process");
const path = require("node:path");
const library = require("./horoscope-interpretations");
const houseNames = require("./releasing-interpretations.json").houses;

const DIR = path.join(__dirname, "releasing"); // shares the releasing calculator's Python environment
const TIMEOUT_MS = 30000;
const ORDINAL = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "11th", "12th"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const httpError = (status, message, extra) => Object.assign(new Error(message), { status, extra });
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const phrase = (house) => houseNames[house].phrase;
const the = (planet) => (planet === "Sun" || planet === "Moon" ? `the ${planet}` : planet);
const pointName = (p) => ({ ASC: "your Ascendant", MC: "your Midheaven" })[p] || `your birth ${p}`;

function calculate(input) {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(DIR, "venv/bin/python"), [path.join(__dirname, "horoscope/year.py")], { timeout: TIMEOUT_MS, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", reject);
    child.stdin.on("error", () => {}); // the exit code below reports the failure
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`horoscope exited ${code}: ${err.trim().split("\n").pop()}`));
      try { resolve(JSON.parse(out)); } catch (e) { reject(e); }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

/** Whether a contact is an easy one. Meeting a planet is easy with Jupiter and the North Node, and testing with the others. */
const kindOf = (t) => (t.aspect === "trine" || t.aspect === "sextile" || (t.aspect === "conjunction" && (t.planet === "Jupiter" || t.planet === "North Node")) ? "easy" : "hard");

const WEIGHT = {
  planet: { Pluto: 5, Neptune: 4.5, Uranus: 4.5, Saturn: 4, Jupiter: 2.8, Chiron: 2.8, "North Node": 2.6, Lilith: 1.6 },
  point: { Sun: 3, Moon: 3, ASC: 3, MC: 2.6, Venus: 2.2, Mars: 2, Mercury: 2, Saturn: 1.5, Jupiter: 1.2 },
  aspect: { conjunction: 1.5, opposition: 1.35, square: 1.3, trine: 1, sextile: 0.7 },
};
const weigh = (t) => WEIGHT.planet[t.planet] * (t.point === t.planet ? 2.8 : WEIGHT.point[t.point]) * WEIGHT.aspect[t.aspect] * (t.exact.length ? 1.2 : 0.7);

/** Dates written for one year: the year itself only appears when a date falls outside it. */
function dates(year) {
  const day = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8))}${Number(iso.slice(0, 4)) === year ? "" : `, ${iso.slice(0, 4)}`}`;
  const first = `${year}-01-01`, last = `${year}-12-31`;
  const window = ([from, to]) => {
    if (from <= first && to >= last) return "all year";
    if (from <= first) return `from the start of the year to ${day(to)}`;
    if (to >= last) return `from ${day(from)} to the end of the year`;
    return from === to ? `on ${day(from)}` : `from ${day(from)} to ${day(to)}`;
  };
  return { day, window, windows: (t) => list(t.windows.map(window)) };
}

const monthOf = (iso) => Number(iso.slice(5, 7)) - 1;
const marks = (t) => (t.exact.length ? t.exact : [t.peak]);
const spellOn = (rows, iso) => rows.find((r) => r.start <= iso && r.end >= iso);

/** Adds what the wording needs to each transit, strongest first. */
function prepare(chart) {
  return chart.transits.map((t) => ({ ...t, kind: kindOf(t), weight: weigh(t) })).sort((a, b) => b.weight - a.weight);
}

const brief = (t) => library.briefs[t.planet][t.point][t.kind];
const own = (t) => (t.point === t.planet ? `its own place in your birth chart` : pointName(t.point));
const does = (t, voice) => `${t.planet} ${voice.vary(`${t.planet}${t.kind}`, library.verbs[t.planet][t.kind])} ${library.points[t.point]}`;

/** Whether a quick contact, lasting a day or two, is an easy one. */
const quickKind = (t) => (t.aspect === "trine" || (t.aspect === "conjunction" && t.planet !== "Mars") ? "easy" : "hard");

/** The sentences are built with the planet's name, and only the North Node needs "the" in front of it. */
const articles = (text) => text.replace(/(^|[.?!:]\** |\n|### |- )North Node(?!,)/gm, "$1The North Node").replace(/(?<!\b(?:[Tt]he|birth) )North Node/g, "the North Node");

module.exports = { MONTHS, ORDINAL, httpError, capital, list, phrase, the, pointName, calculate, dates, monthOf, marks, spellOn, prepare, brief, own, does, quickKind, articles };
