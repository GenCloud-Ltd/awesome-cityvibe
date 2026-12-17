'use strict';

// Text helpers shared by adapters and plugins.

/** Wraps a value in an array: undefined/null → [], array → itself, anything else → [value]. */
function toArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Collapses runs of whitespace (including newlines) into one space and trims. */
function cleanText(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Cuts `value` to at most `max` characters (code points), ending with "…" when cut.
 * Cuts at a word boundary when one is near the end.
 */
function truncate(value, max) {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  let cut = chars.slice(0, max - 1).join('');
  const space = cut.lastIndexOf(' ');
  if (space > max * 0.7) cut = cut.slice(0, space);
  return `${cut.replace(/[\s,;:.\-–—]+$/, '')}…`;
}

/** Number of characters (code points), the unit the Item v1 limits count in. */
function charLength(value) {
  return Array.from(value).length;
}

/**
 * Decodes a response body. UTF-8 unless a byte order mark says otherwise; the XML/HTML
 * declared encoding is ignored on purpose (real feeds declare UTF-16 and send UTF-8).
 * The BOM is removed.
 */
function decodeText(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(buf.subarray(3));
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buf.subarray(2));
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buf.subarray(2));
  }
  return new TextDecoder('utf-8').decode(buf);
}

/** Removes a leading byte order mark from an already decoded string. */
function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

module.exports = { toArray, cleanText, truncate, charLength, decodeText, stripBom };
