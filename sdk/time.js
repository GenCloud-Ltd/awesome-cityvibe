'use strict';

// Date and time helpers. No dependencies: Intl does the time-zone work.

const DATE_TOKENS = /yyyy|MM|dd|HH|mm|ss/g;

const partsFormatters = new Map();

function partsFormatter(timeZone) {
  let f = partsFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    partsFormatters.set(timeZone, f);
  }
  return f;
}

/** Throws a RangeError for an unknown IANA zone name. */
function assertTimeZone(timeZone) {
  partsFormatter(timeZone);
  return timeZone;
}

/**
 * The wall-clock parts of `date` in `timeZone`:
 * `{ year, month, day, hour, minute, second }` (numbers, month 1-12).
 */
function zonedParts(date, timeZone) {
  const out = {};
  for (const p of partsFormatter(timeZone).formatToParts(date)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    hour: out.hour,
    minute: out.minute,
    second: out.second,
  };
}

/** Offset of `timeZone` from UTC at `date`, in milliseconds (east positive). */
function zoneOffsetMs(date, timeZone) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const ms = date.getTime() - (date.getTime() % 1000);
  return asUtc - ms;
}

/** Wall-clock time in `timeZone` → Date. */
function zonedToDate(year, month, day, hour, minute, second, ms, timeZone) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  let offset = zoneOffsetMs(new Date(guess), timeZone);
  let t = guess - offset;
  const offset2 = zoneOffsetMs(new Date(t), timeZone);
  if (offset2 !== offset) t = guess - offset2;
  return new Date(t);
}

const ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/**
 * Parses an ISO 8601 date-time robustly. Accepts offsets `Z`, `+02:00`, `+0200` and `+02`.
 * A value without an offset is read in `timeZone` (UTC when not given).
 * Returns a Date, or null when the value is not a date.
 */
function parseDateTime(value, timeZone) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== 'string') return null;
  const m = ISO_RE.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h = '0', mi = '0', s = '0', frac = '0', off] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  const ms = Math.round(Number(`0.${frac}`) * 1000);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 24 || minute > 59 || second > 60) {
    return null;
  }
  let date;
  if (off) {
    let offsetMin = 0;
    if (off.toUpperCase() !== 'Z') {
      const sign = off[0] === '-' ? -1 : 1;
      const digits = off.slice(1).replace(':', '');
      offsetMin = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || '0'));
    }
    date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms) - offsetMin * 60000);
  } else if (timeZone) {
    date = zonedToDate(year, month, day, hour, minute, second, ms, timeZone);
  } else {
    date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  }
  return Number.isNaN(date.getTime()) ? null : date;
}

/** ISO 8601 string in UTC, or undefined. */
function toIso(value, timeZone) {
  const d = parseDateTime(value, timeZone);
  return d ? d.toISOString() : undefined;
}

const pad = (n, w = 2) => String(n).padStart(w, '0');

/**
 * Formats `date` as seen in `timeZone` with the tokens yyyy, MM, dd, HH, mm, ss,
 * e.g. formatInZone(now, 'Europe/Sofia', 'yyyyMMdd') → '20261217'.
 * `dayOffset` moves the calendar date (not the clock) by whole days.
 */
function formatInZone(date, timeZone, pattern, dayOffset = 0) {
  const p = zonedParts(date, timeZone);
  let { year, month, day } = p;
  if (dayOffset) {
    const shifted = new Date(Date.UTC(year, month - 1, day + dayOffset));
    year = shifted.getUTCFullYear();
    month = shifted.getUTCMonth() + 1;
    day = shifted.getUTCDate();
  }
  const values = {
    yyyy: pad(year, 4),
    MM: pad(month),
    dd: pad(day),
    HH: pad(p.hour),
    mm: pad(p.minute),
    ss: pad(p.second),
  };
  return pattern.replace(DATE_TOKENS, (t) => values[t]);
}

const PLACEHOLDER_RE = /\{([^{}]*)\}/g;

/** A placeholder's pattern and its own day offset: `yyyy-MM-dd+60` → ['yyyy-MM-dd', 60]. */
const OFFSET_RE = /([+-]\d{1,3})$/;
function splitOffset(inner) {
  const m = OFFSET_RE.exec(inner);
  return m ? [inner.slice(0, -m[1].length), Number(m[1])] : [inner, 0];
}

/** Placeholders in a URL template that are not date patterns (an optional +N / -N days is fine). */
function unknownPlaceholders(template) {
  const bad = [];
  for (const m of template.matchAll(PLACEHOLDER_RE)) {
    const [pattern] = splitOffset(m[1]);
    if (!pattern || pattern.replace(DATE_TOKENS, '').replace(/[-_.:T]/g, '') !== '') bad.push(m[0]);
  }
  return bad;
}

/**
 * Fills `{yyyyMMdd}`-style placeholders in a URL template with the date in `timeZone`.
 * `dayOffset` -1 gives yesterday's date; a placeholder may add its own, `{yyyy-MM-dd+60}`.
 */
function expandDateTemplate(template, date, timeZone, dayOffset = 0) {
  return template.replace(PLACEHOLDER_RE, (_, inner) => {
    const [pattern, own] = splitOffset(inner);
    return formatInZone(date, timeZone, pattern, dayOffset + own);
  });
}

/** True when the template contains a date placeholder. */
function hasDatePlaceholder(template) {
  PLACEHOLDER_RE.lastIndex = 0;
  return /\{[^{}]+\}/.test(template);
}

module.exports = {
  assertTimeZone,
  zonedParts,
  zoneOffsetMs,
  parseDateTime,
  toIso,
  formatInZone,
  expandDateTemplate,
  unknownPlaceholders,
  hasDatePlaceholder,
};
