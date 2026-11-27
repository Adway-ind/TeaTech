export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Drops keys whose value is undefined so partial updates only touch sent fields. */
export function compact(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

/** Parses ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive) into a [from, to) Date range. */
export function dateRange(query) {
  const parse = (v, field) => {
    if (!v) return undefined;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
    if (!m) throw new HttpError(400, `${field} must be a date like 2026-01-31`);
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  const from = parse(query.from, 'From date');
  let to = parse(query.to, 'To date');
  if (to) to = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1);
  return { from, to };
}

export function startOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
