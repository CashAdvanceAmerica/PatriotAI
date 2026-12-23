import { parsePhoneNumberFromString } from 'libphonenumber-js';

/**
 * Phone normalization (Phase 2, master spec section 55/58).
 *
 * Every phone number a lead/DNC entry stores is normalized to strict
 * E.164 (`+1XXXXXXXXXX` for US/Canada) before it is ever compared,
 * deduped or persisted as `phone_normalized`. `phone_original` always
 * keeps exactly what the user typed/imported, for audit and re-review.
 *
 * This module intentionally never "best guesses" an ambiguous number -
 * anything that libphonenumber-js cannot parse as a valid US/Canada
 * number is returned with `valid: false` and a human-readable reason, so
 * callers (single add, bulk add, CSV import) can flag the row instead of
 * silently storing a bad number.
 */

export interface NormalizedPhone {
  valid: true;
  /** Exactly what was supplied, untouched. */
  original: string;
  /** Strict E.164, e.g. "+14845551234". */
  e164: string;
  /** ISO country code, e.g. "US". */
  countryCode: string;
  /** The national significant number, e.g. "4845551234". */
  nationalNumber: string;
}

export interface InvalidPhone {
  valid: false;
  original: string;
  reason: string;
}

export type PhoneNormalizationResult = NormalizedPhone | InvalidPhone;

/**
 * Normalizes a single phone number string. Defaults to assuming US/Canada
 * (`+1`) when no country code is present in the input, since Phase 2's
 * leads/DNC data is US-market per the spec - a bare 10-digit number like
 * "4845551234" is treated as a US number, not silently accepted as some
 * other country's number.
 */
/**
 * Removes what copy-paste adds to a number without the user seeing it:
 * invisible direction/format marks (WhatsApp, Windows, web pages add
 * U+202A..U+202E, U+200E/F, U+2066..U+2069, zero-width spaces), non-
 * breaking and other Unicode spaces, Unicode dashes and full-width digits,
 * a "tel:" prefix, and a trailing extension label is left to fail as before.
 */
export function cleanPhoneInput(input: string): string {
  return input
    .normalize('NFKC') // full-width digits/plus/parentheses -> ASCII
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/g, '')
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\t]/g, ' ')
    .replace(/[\u2010-\u2015\u2212\uFE63\uFF0D]/g, '-')
    .replace(/^\s*tel:\s*/i, '')
    .replace(/[\/_]/g, ' ')
    .trim();
}

export function normalizePhoneNumber(input: string): PhoneNormalizationResult {
  const original = input;
  const trimmed = cleanPhoneInput(input ?? '');

  if (!trimmed) {
    return { valid: false, original, reason: 'Phone number is empty.' };
  }

  // Reject obviously non-phone input early (letters, etc.) - libphonenumber
  // will sometimes still "parse" garbage down to nothing useful.
  if (!/^[+()\-.\s\d]+$/.test(trimmed)) {
    const bad = Array.from(new Set(trimmed.replace(/[+()\-.\s\d]/g, '').split(''))).slice(0, 5);
    const shown = bad.map((c) => (/[\x21-\x7e]/.test(c) ? `"${c}"` : `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`)).join(', ');
    return { valid: false, original, reason: `Phone number contains invalid characters (${shown}). Use digits only, e.g. +1 856 369 7859.` };
  }

  const digitCount = trimmed.replace(/\D/g, '').length;
  if (digitCount < 10) {
    return { valid: false, original, reason: 'Phone number has too few digits.' };
  }
  if (digitCount > 15) {
    return { valid: false, original, reason: 'Phone number has too many digits.' };
  }

  let parsed;
  try {
    parsed = parsePhoneNumberFromString(trimmed, 'US');
  } catch {
    return { valid: false, original, reason: 'Phone number could not be parsed.' };
  }

  if (!parsed || !parsed.isValid()) {
    return { valid: false, original, reason: 'Phone number is not a valid, dialable number.' };
  }

  // Phase 2 scope is US/Canada dialing; a validly-formatted-but-foreign
  // number is flagged rather than silently normalized, since the rest of
  // the platform (DIDs, dialer) assumes NANP numbers for now.
  if (parsed.country !== 'US' && parsed.country !== 'CA') {
    return {
      valid: false,
      original,
      reason: `Phone number resolves to ${parsed.country ?? 'a non-US/Canada'} country code, which is not supported yet.`,
    };
  }

  return {
    valid: true,
    original,
    e164: parsed.number,
    countryCode: parsed.country ?? 'US',
    nationalNumber: parsed.nationalNumber,
  };
}

export function isValidNormalizedPhone(result: PhoneNormalizationResult): result is NormalizedPhone {
  return result.valid;
}
