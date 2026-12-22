/**
 * The ONE place lead filters are applied - the Leads list, "select all
 * matching" bulk actions and the leads export all go through it, so a
 * bulk delete or export can never cover different leads than the list
 * the user is looking at.
 */
export interface LeadFilter {
  lead_list_id?: string | null;
  status?: string;
  is_dnc?: boolean;
  search?: string;
  name?: string;
  email?: string;
  /** Case-insensitive match on the lead's state (e.g. "PA"). */
  state?: string;
  /** "never": no call placed yet; "called": at least one call. */
  called?: 'never' | 'called';
  /** Only leads with a callback scheduled. */
  has_callback?: boolean;
  created_from?: string;
  created_to?: string;
  /** The lead's last call outcome, by disposition name ("Voicemail"). */
  last_disposition?: string;
}

/** Strips characters PostgREST's or()/ilike syntax treats specially. */
function safeTerm(value: string): string {
  return value.replace(/[%,()*\\]/g, ' ').trim();
}

export function applyLeadFilters<B>(builder: B, filter: LeadFilter): B {
  let b = builder as any;
  if (filter.lead_list_id) b = b.eq('lead_list_id', filter.lead_list_id);
  if (filter.status) b = b.eq('status', filter.status);
  if (filter.is_dnc !== undefined) b = b.eq('is_dnc', filter.is_dnc);
  if (filter.search) {
    const raw = filter.search.trim();
    // A phone search only when it's all digits and phone punctuation;
    // an email like "jane897@gmail.com" is a text search.
    const looksLikePhone = /^[\d\s()+.-]+$/.test(raw) && raw.replace(/\D/g, '').length >= 3;
    if (looksLikePhone) {
      b = b.ilike('phone_normalized', `%${raw.replace(/\D/g, '')}%`);
    } else if (raw.includes('@')) {
      const term = safeTerm(raw);
      if (term) b = b.ilike('email', `%${term}%`);
    } else {
      // Each word must match the first name, last name or email, so
      // "Brenda Albitre" finds Brenda Albitre.
      for (const word of safeTerm(raw).split(/\s+/).filter(Boolean)) {
        b = b.or(`first_name.ilike.%${word}%,last_name.ilike.%${word}%,email.ilike.%${word}%,phone_normalized.ilike.%${word}%`);
      }
    }
  }
  if (filter.name) {
    for (const word of safeTerm(filter.name).split(/\s+/).filter(Boolean)) {
      b = b.or(`first_name.ilike.%${word}%,last_name.ilike.%${word}%`);
    }
  }
  if (filter.email) {
    const term = safeTerm(filter.email);
    if (term) b = b.ilike('email', `%${term}%`);
  }
  if (filter.state) {
    const state = safeTerm(filter.state);
    if (state) b = b.ilike('state', state);
  }
  if (filter.called === 'never') b = b.is('last_called_at', null);
  if (filter.called === 'called') b = b.not('last_called_at', 'is', null);
  if (filter.has_callback) b = b.not('next_callback_at', 'is', null);
  if (filter.last_disposition) b = b.eq('last_disposition', filter.last_disposition);
  if (filter.created_from) b = b.gte('created_at', filter.created_from);
  if (filter.created_to) b = b.lte('created_at', filter.created_to);
  return b as B;
}
