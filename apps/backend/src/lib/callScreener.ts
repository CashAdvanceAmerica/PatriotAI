/**
 * Automated call screeners (Google Voice, iPhone/Android call screening,
 * carrier screening) - shared by the live voicemail watch and the
 * disposition engine.
 */

/** Screener prompts. Automated call screeners (Google Voice, carrier and phone screening)
 * want the caller's name, then try to connect a real person. Not a
 * voicemail: the agent says its name and waits. These are checked before
 * the voicemail phrases, which "record your name" or "say your name after
 * the tone" would otherwise match. */
const CALL_SCREENER = [
  /\b(say|state|record|tell me|tell us|give) (me |us )?(your|ur) (full )?name\b/i,
  /\bgoogle voice\b/i,
  /\b(try|trying|attempt|attempting) to connect you\b/i,
  /\bsee if (this person|the person|they|he|she|i|we) (is|are|am|can|'?re)\b.{0,30}\b(available|connect|take|reach)/i,
  /\b(call|screening) (screen|service)\b/i,
  /\bscreening (this |your )?call/i,
  /\breason (for|you'?re|you are) (your call|calling|the call)\b/i,
  /\bwho('?s| is) calling\b.{0,40}\b(why|reason|purpose)\b/i,
  // Google's Call Assist / Call Screen.
  /\bcall assist\b/i,
  /\brecording this call for the person\b/i,
  /\bbefore i (try to )?connect you\b/i,
  /\bwhat (you'?re|you are) calling about\b/i,
  /\bsay your name and why\b/i,
];

/** The screener reporting the person declined or isn't there. */
const SCREENER_DECLINED = /\b(can'?t|cannot|unable to) take your call\b|\b(is|are) (not |un)available\b|\bhave a (nice|good|great) day\b|\bgoodbye\b/i;

export function isCallScreener(text: string): boolean {
  return CALL_SCREENER.some((re) => re.test(text));
}

/** Short leftovers of a screener prompt the transcriber splits off
 * ("Calling.", "For calling,") - not a person talking. */
function isScreenerFragment(text: string): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length <= 3 && /\b(calling|call|name|reason|available|connect)\b/i.test(text);
}

/** True when a screener phrase in "a b" starts in a and ends in b. */
function phraseAcross(a: string, b: string): boolean {
  const joined = `${a} ${b}`;
  const cut = a.length;
  for (const re of [...CALL_SCREENER, SCREENER_DECLINED]) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of joined.matchAll(g)) {
      if (m.index !== undefined && m.index < cut && m.index + m[0].length > cut + 1) return true;
    }
  }
  return false;
}

/** True when a call screener answered and nobody but the screener ever
 * spoke on the other side - the person never came on the line. */
export function screenerOnlyCall(callerLines: string[]): boolean {
  const lines = callerLines.map((l) => l.trim()).filter(Boolean);
  if (!lines.some(isCallScreener)) return false;
  const screenerish = (l: string) => isCallScreener(l) || isScreenerFragment(l) || SCREENER_DECLINED.test(l);
  // The transcriber splits sentences across lines ("...cannot" / "take
  // your call"): a line also counts when a phrase runs across its break
  // with a neighbour.
  return lines.every((l, i) => screenerish(l) || (i > 0 && phraseAcross(lines[i - 1], l)) || (i < lines.length - 1 && phraseAcross(l, lines[i + 1])));
}
