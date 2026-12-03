/* Recorded live transport, hour by hour, in this browser (IndexedDB).

   TomTom's flow tiles are a live feed: there is no free archive to ask for
   yesterday at 09:00. So the page records its own. Each live result is kept
   as one snapshot per dataset, date and hour (a later refresh in the same
   hour replaces it), holding the transport emission of every SAFAR cell. The
   calendar and the 24-hour slider replay these snapshots; hours with none
   are estimated, and marked as such. */

export interface Snapshot {
  key: string;          /* `${ds}|${date}|${hh}` */
  ds: string;           /* dataset id, e.g. delhi-pm25 */
  date: string;         /* YYYY-MM-DD, local time */
  hour: number;         /* 0–23 */
  at: number;           /* when the traffic was fetched, ms */
  live: Float32Array;   /* g/hr per SAFAR cell */
  meanSpeed: number;    /* km/h */
  congested: number;    /* share of road congested, 0–1 */
}

const DB = 'safar-live-history', STORE = 'snapshots';
let dbP: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbP ??= new Promise((ok, fail) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: 'key' });
      s.createIndex('ds', 'ds');
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => { dbP = null; fail(req.error); };
  });
  return dbP;
}

export const dateKey = (t: number | Date) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export async function saveSnapshot(s: Omit<Snapshot, 'key'>): Promise<void> {
  const d = await db();
  await new Promise<void>((ok, fail) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ ...s, key: `${s.ds}|${s.date}|${String(s.hour).padStart(2, '0')}` });
    tx.oncomplete = () => ok();
    tx.onerror = () => fail(tx.error);
  });
}

/* Every recorded date of a dataset, with its recorded hours. */
export async function recordedDays(ds: string): Promise<Map<string, number[]>> {
  const d = await db();
  const keys = await new Promise<IDBValidKey[]>((ok, fail) => {
    const req = d.transaction(STORE).objectStore(STORE).getAllKeys(IDBKeyRange.bound(ds + '|', ds + '|￿'));
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  const out = new Map<string, number[]>();
  for (const k of keys) {
    const [, date, hh] = String(k).split('|');
    out.set(date, [...(out.get(date) || []), Number(hh)].sort((a, b) => a - b));
  }
  return out;
}

/* The 24 hours of one date; null where nothing was recorded. */
export async function loadDay(ds: string, date: string): Promise<(Snapshot | null)[]> {
  const d = await db();
  const rows = await new Promise<Snapshot[]>((ok, fail) => {
    const req = d.transaction(STORE).objectStore(STORE).getAll(IDBKeyRange.bound(`${ds}|${date}|`, `${ds}|${date}|￿`));
    req.onsuccess = () => ok(req.result as Snapshot[]);
    req.onerror = () => fail(req.error);
  });
  const day: (Snapshot | null)[] = new Array(24).fill(null);
  for (const r of rows) day[r.hour] = r;
  return day;
}

/* Every recorded hour of a dataset, reduced to the sum over a few cells
   (a place's cell, or a hotspot's cells): transport g/hr. Reads the snapshots
   one by one, so it stays light on memory as the record grows. */
export interface CellRecord { date: string; hour: number; at: number; v: number }
export async function cellHistory(ds: string, cells: number[]): Promise<CellRecord[]> {
  const d = await db();
  return new Promise((ok, fail) => {
    const out: CellRecord[] = [];
    const req = d.transaction(STORE).objectStore(STORE).openCursor(IDBKeyRange.bound(ds + '|', ds + '|￿'));
    req.onsuccess = () => {
      const c = req.result;
      if (!c) { ok(out); return; }
      const s = c.value as Snapshot;
      let v = 0;
      for (const i of cells) v += s.live[i] || 0;
      out.push({ date: s.date, hour: s.hour, at: s.at, v });
      c.continue();
    };
    req.onerror = () => fail(req.error);
  });
}

/* Patterns in a cell record: the typical day (mean by hour of day), each
   day's mean, each month's mean and the mean by weekday. */
export function patterns(rec: CellRecord[]) {
  const byHour = Array.from({ length: 24 }, () => ({ s: 0, n: 0 }));
  const byDay = new Map<string, { s: number; n: number }>();
  const byWeekday = Array.from({ length: 7 }, () => ({ s: 0, n: 0 }));
  const byMonth = new Map<string, { s: number; n: number; days: Set<string> }>();
  for (const r of rec) {
    byHour[r.hour].s += r.v; byHour[r.hour].n++;
    const d = byDay.get(r.date) ?? { s: 0, n: 0 }; d.s += r.v; d.n++; byDay.set(r.date, d);
    const wd = new Date(r.date + 'T00:00').getDay(); byWeekday[wd].s += r.v; byWeekday[wd].n++;
    const m = r.date.slice(0, 7), mm = byMonth.get(m) ?? { s: 0, n: 0, days: new Set<string>() };
    mm.s += r.v; mm.n++; mm.days.add(r.date); byMonth.set(m, mm);
  }
  return {
    hours: rec.length,
    days: byDay.size,
    hourMean: byHour.map(x => (x.n ? x.s / x.n : null)),
    hourCount: byHour.map(x => x.n),
    dayMean: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, x]) => ({ date, v: x.s / x.n, n: x.n })),
    weekdayMean: byWeekday.map(x => (x.n ? x.s / x.n : null)),
    monthMean: [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, x]) => ({ month, v: x.s / x.n, hours: x.n, days: x.days.size }))
  };
}
export type Patterns = ReturnType<typeof patterns>;
