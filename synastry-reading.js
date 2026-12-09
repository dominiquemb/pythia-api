const library = require("./synastry-interpretations.json");
const { houseOverlays, hasKnownTime } = require("./synastry-houses");

const FEATURED_POINTS = ["Chiron", "North Node"];
const QUICK_LIMIT = 4;
const CLOSEST_LIMIT = 5;
const GROUPS = {
  supportive: ["trine", "sextile"],
  challenging: ["square", "opposition"],
  blending: ["conjunction"],
};

function safeName(label) {
  return String(label ?? "").replace(/[[\]*\r\n]+/g, " ").replace(/\s+/g, " ").trim() || "This person";
}

function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (_, key) => values[key]);
}

// Picks one of several wordings, the same one every time for a given contact,
// so long readings don't repeat the same sentence for every aspect of a kind.
function pick(options, seed) {
  if (!Array.isArray(options)) return options;
  let hash = 0;
  for (const ch of String(seed)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return options[hash % options.length];
}

const seedOf = (aspect, salt = "") => aspect.a + "|" + aspect.b + "|" + aspect.aspect + "|" + salt;

function orbSentence(aspect) {
  const orb = aspect.orb;
  const level = orb < 1 ? "exact" : orb < 3 ? "clear" : "wide";
  return fill(pick(library.orbStrength[level], seedOf(aspect, "orb")), { orb: Number(orb).toFixed(1) });
}

// Where the contact is likely to show up day to day, for each person.
function arenaSentence(aspect, names) {
  const { a, b } = aspect;
  const arenaA = library.arenas[a], arenaB = library.arenas[b];
  if (!arenaA || !arenaB) return "";
  if (a === b) return fill(pick(library.arenaSameTemplates, seedOf(aspect, "arena")), { arena: arenaA });
  return fill(pick(library.arenaTemplates, seedOf(aspect, "arena")), { arenaA, arenaB, nameA: names.a, nameB: names.b });
}

// A full paragraph for one contact: meaning, how this kind of aspect plays out, where it shows up,
// how strong it is, and something to try (unless the specific pair wording already gives advice).
function longDetail(aspect, names) {
  const { a, b, aspect: type } = aspect;
  const pair = library.pairDetails[a + "|" + b]?.[type] || library.pairDetails[b + "|" + a]?.[type];
  const parts = [
    describe(aspect, names, "detail"),
    pick(library.aspects[type].dynamic, seedOf(aspect, "dynamic")),
    arenaSentence(aspect, names),
    orbSentence(aspect),
  ];
  if (!pair) parts.push(pick(library.aspects[type].try, seedOf(aspect, "try")));
  return parts.filter(Boolean).join(" ");
}

function overview(calculated, names, cite) {
  if (!calculated.length) return "";
  const count = types => calculated.filter(({ aspect }) => types.includes(aspect)).length;
  const supportive = count(GROUPS.supportive), challenging = count(GROUPS.challenging), blending = count(GROUPS.blending);
  const total = calculated.length;
  const balance = supportive > challenging * 1.5
    ? "The overall balance leans supportive: there is more natural flow than friction, so the work is mostly about not taking that ease for granted."
    : challenging > supportive * 1.5
      ? "The overall balance leans toward friction: there is a lot of energy here, and it goes furthest when you treat differences as something to work through together."
      : "Ease and friction are fairly balanced, so the relationship is likely to feel comfortable in some areas and demanding in others.";
  return [
    "## Overview",
    names.a + " and " + names.b + " share " + total + " major contact" + (total === 1 ? "" : "s") + " between their charts: " +
      supportive + " supportive, " + challenging + " challenging and " + blending + " blending (conjunctions). " + balance,
    "The tightest contact is " + cite(calculated[0]) + ". Below, every contact is described, closest first.",
  ].join("\n");
}

function describe(aspect, names, kind) {
  const { a, b, aspect: type } = aspect;
  if (kind === "detail") {
    const direct = library.pairDetails[a + "|" + b]?.[type];
    const reverse = library.pairDetails[b + "|" + a]?.[type];
    if (direct || reverse) {
      return fill(direct || reverse, {
        firstOwner: direct ? names.a : names.b,
        secondOwner: direct ? names.b : names.a,
      });
    }
  }
  return fill(library.aspects[type][kind], {
    first: names.a + "’s " + library.topics[a],
    second: names.b + "’s " + library.topics[b],
  });
}

function featuredContacts(calculated, point) {
  return calculated.filter(({ a, b }) => a === point || b === point);
}

function closestContacts(contacts, point) {
  return [...new Set([contacts.find(({ a }) => a === point), contacts.find(({ b }) => b === point)].filter(Boolean))];
}

function featuredSection(point, contacts, charts, cite, names) {
  const available = charts.filter(chart => Number.isFinite(chart.positions?.[point]?.longitude)).length;
  const lines = ["## " + point];
  if (available === 0) lines.push("Position data is unavailable in both charts.");
  if (available === 1) lines.push("Position data is available in one chart.");
  if (!contacts.length && available) lines.push("No calculated cross-chart " + point + " aspects are within orb.");

  for (const contact of contacts) {
    const marker = cite(contact);
    // AI readings pass no names and get a plain list; library readings interpret every entry.
    if (!names) {
      lines.push("- " + marker);
      continue;
    }
    const onFirstChart = contact.a === point;
    const topic = library.topics[onFirstChart ? contact.b : contact.a];
    const interpretation = fill(library.featured[point][contact.aspect], {
      owner: onFirstChart ? names.a : names.b,
      otherOwner: onFirstChart ? names.b : names.a,
      topic,
    });
    const otherPoint = onFirstChart ? contact.b : contact.a;
    const arena = library.arenas[otherPoint]
      ? fill(pick(library.featuredArenaTemplates, seedOf(contact, point)), { arena: library.arenas[otherPoint] })
      : "";
    lines.push("- " + [interpretation, arena, orbSentence(contact)].filter(Boolean).join(" ") + " " + marker);
  }
  return lines.join("\n");
}

const HOUSE_SYSTEM_NAMES = { P: "Placidus", W: "Whole Sign", E: "Equal", K: "Koch", O: "Porphyry", R: "Regiomontanus", C: "Campanus" };
const ORDINALS = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "11th", "12th"];
const ANGULAR = [1, 4, 7, 10];

// Where each person's planets fall in the other's houses. Only for charts with a known birth time.
function houseSection({ labelA, labelB, chartA, chartB }) {
  const names = { a: safeName(labelA), b: safeName(labelB) };
  const { aInB, bInA } = houseOverlays(chartA, chartB);
  const lines = ["## House overlays", library.houseOverlayIntro];
  const direction = (overlays, planetOwner, houseOwner, planetsChart) => {
    if (!overlays) {
      lines.push(fill(library.houseUnknown, { name: houseOwner, other: planetOwner }));
      return;
    }
    const system = HOUSE_SYSTEM_NAMES[(houseOwner === names.a ? chartA : chartB)?.houses?.system] || "Placidus";
    lines.push("### " + planetOwner + "’s planets in " + houseOwner + "’s houses (" + system + ")");
    if (!hasKnownTime(planetsChart)) lines.push(fill(library.moonUnknown, { name: planetOwner }));
    for (const { planet, house, planetSign, houseSign } of overlays) {
      const seed = planet + "|" + house + "|" + planetOwner;
      const values = {
        planetOwner, houseOwner, planet, planetSign, houseSign, topic: library.topics[planet] || planet,
        ordinal: ORDINALS[house], meaning: library.houses[String(house)],
      };
      const parts = [
        fill(pick(library.houseOverlayTemplates, seed), values),
        fill(pick(library.houseOverlayEffects, seed + "effect"), values),
        fill(library.houseSignNotes[planetSign === houseSign ? "same" : "different"], values),
      ];
      if (ANGULAR.includes(house)) parts.push(fill(library.angularHouseNote, values));
      lines.push("- " + parts.join(" "));
    }
  };
  direction(aInB, names.a, names.b, chartA);
  direction(bInA, names.b, names.a, chartB);
  return lines.join("\n");
}

// Aspects arrive in order of increasing orb. Save only the aspects cited by the reading.
function buildComparisonReading({ labelA, labelB, chartA, chartB, calculated, relationship }) {
  const names = { a: safeName(labelA), b: safeName(labelB) };
  const citations = new Map();
  const cite = aspect => {
    if (!citations.has(aspect)) citations.set(aspect, citations.size + 1);
    return "[[aspect:" + citations.get(aspect) + "]]";
  };
  const quickPoints = kind => calculated.filter(aspect => library.aspects[aspect.aspect][kind]).slice(0, QUICK_LIMIT)
    .map(aspect => describe(aspect, names, kind) + " " + cite(aspect));

  const pros = quickPoints("strength");
  const cons = quickPoints("challenge");
  // Every contact is interpreted: the closest few first, then the rest grouped by kind.
  const generalContacts = calculated.filter(({ a, b }) => !FEATURED_POINTS.includes(a) && !FEATURED_POINTS.includes(b));
  const closest = generalContacts.slice(0, CLOSEST_LIMIT);
  const rest = generalContacts.slice(CLOSEST_LIMIT);
  const entry = aspect => "- " + longDetail(aspect, names) + " " + cite(aspect);
  const sections = [];
  if (!calculated.length) sections.push("No major cross-chart aspects are within orb for these charts.");
  const intro = overview(calculated, names, cite);
  if (intro) sections.push(intro);
  if (closest.length) sections.push(["## Closest contacts", ...closest.map(entry)].join("\n"));
  for (const [group, types] of Object.entries(GROUPS)) {
    const inGroup = rest.filter(({ aspect }) => types.includes(aspect));
    if (inGroup.length) sections.push(["## " + library.groups[group], library.groupIntros[group], ...inGroup.map(entry)].join("\n"));
  }
  sections.push(...FEATURED_POINTS.map(point => featuredSection(point, featuredContacts(calculated, point), [chartA, chartB], cite, names)));
  sections.push(houseSection({ labelA, labelB, chartA, chartB }));
  const tips = [library.relationshipTips[relationship] ?? library.relationshipTips.general];
  const tightestChallenge = calculated.find(({ aspect }) => GROUPS.challenging.includes(aspect));
  if (tightestChallenge) {
    tips.push("Start with your tightest challenge, " + cite(tightestChallenge) + ": " +
      pick(library.aspects[tightestChallenge.aspect].try, seedOf(tightestChallenge, "try")));
  }
  sections.push("## What to try\n" + tips.join("\n\n"));

  return { summary: sections.join("\n\n"), pros, cons, aspects: [...citations.keys()], readingSource: "library" };
}

module.exports = { buildComparisonReading, FEATURED_POINTS, featuredContacts, closestContacts, featuredSection, houseSection };
