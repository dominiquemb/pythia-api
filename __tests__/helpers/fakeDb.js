// A tiny in-memory stand-in for the tables the tested routes use.
// Each SQL statement the app sends is matched by pattern; anything unknown fails the test loudly.
const state = { events: new Map(), profiles: new Map(), summaries: new Map(), nextEventId: 1, nextSummaryId: 1, log: [] };

const norm = (sql) => sql.replace(/\s+/g, " ").trim();
const row = (event) => ({ ...event, event_data: JSON.stringify(event.event_data) });

const handlers = [
  [/^INSERT INTO astro_event_data \(user_id, label, event_data\) VALUES/, ([userId, label, data]) => {
    const id = state.nextEventId++;
    state.events.set(id, { event_id: id, user_id: userId, label, event_data: JSON.parse(data), photo_url: null });
    return { insertId: id, affectedRows: 1 };
  }],
  [/^SELECT event_data, label FROM astro_event_data WHERE user_id = \? AND event_id = \?/, ([userId, id]) => {
    const e = state.events.get(Number(id));
    return e && e.user_id === userId ? [row(e)] : [];
  }],
  [/^UPDATE astro_event_data SET label = \?, event_data = \? WHERE event_id = \?/, ([label, data, id]) => {
    const e = state.events.get(Number(id));
    if (!e) return { affectedRows: 0 };
    Object.assign(e, { label, event_data: JSON.parse(data) });
    return { affectedRows: 1 };
  }],
  [/^UPDATE astro_event_data SET event_data = \? WHERE event_id = \?/, ([data, id]) => {
    const e = state.events.get(Number(id));
    if (!e) return { affectedRows: 0 };
    e.event_data = JSON.parse(data);
    return { affectedRows: 1 };
  }],
  [/^SELECT event_id, event_data FROM astro_event_data$/, () => [...state.events.values()].map(row)],
  [/^SELECT event_id, label, event_data, photo_url FROM astro_event_data WHERE event_id = \? AND user_id = \?/, ([id, userId]) => {
    const e = state.events.get(Number(id));
    return e && e.user_id === userId ? [row(e)] : [];
  }],
  [/^SELECT event_id, photo_url FROM astro_event_data WHERE user_id = \? AND event_id IN/, ([userId, ...ids]) =>
    ids.map(Number).map((id) => state.events.get(id)).filter((e) => e && e.user_id === userId).map((e) => ({ event_id: e.event_id, photo_url: e.photo_url }))],
  [/^INSERT INTO synastry_summaries/, ([userId, a, b, labelA, labelB, relationship, summary, prosCons]) => {
    const id = state.nextSummaryId++;
    state.summaries.set(id, { id, user_id: userId, subject_a: a, subject_b: b, label_a: labelA, label_b: labelB, relationship, summary, pros_cons: prosCons, share_token: null, share_snapshot: null });
    return { insertId: id, affectedRows: 1 };
  }],
];

const fakeDb = {
  reset() {
    state.events.clear(); state.profiles.clear(); state.summaries.clear();
    state.nextEventId = 1; state.nextSummaryId = 1; state.log = [];
  },
  get events() { return state.events; },
  get summaries() { return state.summaries; },
  get log() { return state.log; },
  addEvent(userId, label, eventData) {
    const id = state.nextEventId++;
    state.events.set(id, { event_id: id, user_id: userId, label, event_data: eventData, photo_url: null });
    return id;
  },
  async query(sql, params = []) {
    const text = norm(sql);
    state.log.push(text);
    for (const [pattern, handler] of handlers) if (pattern.test(text)) return handler(params);
    throw new Error("fakeDb: unexpected query: " + text);
  },
};

module.exports = { fakeDb };
