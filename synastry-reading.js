const library = require("./synastry-interpretations.json");

const FEATURED_POINTS = ["Chiron", "North Node"];
const QUICK_LIMIT = 4;
const DETAIL_LIMIT = 3;

function safeName(label) {
  return String(label ?? "").replace(/[[\]*\r\n]+/g, " ").replace(/\s+/g, " ").trim() || "This person";
}

function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (_, key) => values[key]);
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

  const closest = names ? closestContacts(contacts, point) : [];
  for (const contact of contacts) {
    const marker = cite(contact);
    if (!closest.includes(contact)) {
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
    lines.push("- " + interpretation + " " + marker);
  }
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
  const generalContacts = calculated.filter(({ a, b }) => !FEATURED_POINTS.includes(a) && !FEATURED_POINTS.includes(b))
    .slice(0, DETAIL_LIMIT);
  const details = generalContacts.map(aspect => "- " + describe(aspect, names, "detail") + " " + cite(aspect));
  const sections = [];
  if (!calculated.length) sections.push("No major cross-chart aspects are within orb for these charts.");
  if (details.length) sections.push(["## Closest contacts", ...details].join("\n"));
  sections.push(...FEATURED_POINTS.map(point => featuredSection(point, featuredContacts(calculated, point), [chartA, chartB], cite, names)));
  sections.push("## What to try\n" + (library.relationshipTips[relationship] ?? library.relationshipTips.general));

  return { summary: sections.join("\n\n"), pros, cons, aspects: [...citations.keys()], readingSource: "library" };
}

module.exports = { buildComparisonReading, FEATURED_POINTS, featuredContacts, closestContacts, featuredSection };
