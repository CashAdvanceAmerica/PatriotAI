/**
 * Phase 9: AI call summaries (master spec section 24-partial - summaries
 * only; the full call evaluator/scoring is Phase 11, out of scope here).
 *
 * Runs once a call's transcript is ready (see services/
 * processCallArtifacts.ts). If no LLM provider is configured
 * (lib/llm/index.ts's getLlmProvider().isConfigured is false, i.e. no
 * OPENAI_API_KEY), this is a structural no-op - `call_summaries` simply
 * never gets a row for that call, and the CDR detail UI shows an honest
 * "Summary requires an LLM provider to be configured" empty state. Never
 * fabricates a summary.
 *
 * The LLM is asked for a strict JSON object; a malformed response is
 * retried once (a fresh, isolated generateText() call, not a "fix your
 * JSON" follow-up prompt - the model gets a full clean attempt), and if
 * still malformed the summary is marked failed (no row written) with the
 * error logged - never a guessed/partial summary persisted.
 */
import { getSupabaseAdmin } from '../lib/supabase.js';
import { AnthropicTextProvider } from '../lib/llm/anthropic.js';
import type { CallSummary } from '@patriotai/shared';
import { sendApplyLinkEmailForCall } from './applyLinkEmail.js';

type Supabase = ReturnType<typeof getSupabaseAdmin>;

const SUMMARY_MODEL = process.env.CALL_SUMMARY_MODEL ?? 'claude-haiku-4-5-20251001';
const summaryProvider = new AnthropicTextProvider();

const SUMMARY_SYSTEM_PROMPT = `You analyze a phone call transcript between an AI voice agent and a caller for a contact-center platform. Respond with ONLY a single JSON object (no markdown fences, no commentary) with exactly these keys:
{
  "summary": "a concise 2-4 sentence summary of what happened on the call",
  "key_points": ["short bullet point", "..."],
  "customer_intent": "one short sentence describing what the caller wanted, or null if unclear",
  "objections": ["objection the caller raised, if any", "..."],
  "questions": ["question the caller asked, if any", "..."],
  "next_action": "a short recommended next action, or null",
  "outcome": "a short label for how the call ended, or null",
  "customer_name": "the caller's own full name as they gave it, or null",
  "customer_email": "the email address the caller gave for themselves, or null",
  "script_completed": true or false
}
key_points, objections and questions must always be arrays (use [] when there are none). Base everything strictly on the transcript - never invent details that are not in it.
For customer_email: the transcript is speech-to-text, so rebuild the address from what the caller spelled out ("at" = @, "dot" = ., digits as digits, lowercase, no spaces). Use the caller's own spelling and their latest correction over the agent's read-backs (e.g. "there's no dot, it's all together" means no dot). Give null if the caller gave no email or it is too unclear to rebuild with confidence.
For script_completed: true ONLY when a real person (not a voicemail, call screener, phone menu or recording) had a genuine conversation with the agent, went through the offer, did not decline, and the agent reached the final step of telling them the application link will be sent. false for anything else - wrong numbers, "who is this?" then a hang-up, "not interested", silence, screeners, voicemails, or a call that ended before that step.`;

export interface ParsedCallSummary {
  summary: string;
  key_points: string[];
  customer_intent: string | null;
  objections: string[] | null;
  questions: string[] | null;
  next_action: string | null;
  outcome: string | null;
  customer_name: string | null;
  customer_email: string | null;
  /** The caller went through the script to the application-link step. */
  script_completed: boolean;
}

/** Extracts and validates the structured summary from a raw LLM text
 * response. Tolerates the model wrapping the JSON in a markdown code
 * fence (common even when explicitly told not to) but otherwise requires
 * a genuinely well-formed object with the required shape - never
 * silently coerces garbage into a fake summary. */
/** A plausible single email address, lowercased; anything else is null. */
export function toEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const email = v.trim().toLowerCase().replace(/\s+/g, '');
  return /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email) ? email : null;
}

export function parseSummaryResponse(raw: string): ParsedCallSummary {
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonText = (fenceMatch ? fenceMatch[1] : raw).trim();
  const parsed = JSON.parse(jsonText);

  if (typeof parsed !== 'object' || parsed === null || typeof parsed.summary !== 'string' || parsed.summary.trim().length === 0) {
    throw new Error('LLM summary response is missing a valid "summary" string field.');
  }

  const toStringArray = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const toNullableStringArray = (v: unknown): string[] | null => (Array.isArray(v) ? toStringArray(v) : null);
  const toNullableString = (v: unknown): string | null => (typeof v === 'string' && v.trim().length > 0 ? v : null);

  return {
    summary: parsed.summary,
    key_points: toStringArray(parsed.key_points),
    customer_intent: toNullableString(parsed.customer_intent),
    objections: toNullableStringArray(parsed.objections),
    questions: toNullableStringArray(parsed.questions),
    next_action: toNullableString(parsed.next_action),
    outcome: toNullableString(parsed.outcome),
    customer_name: toNullableString(parsed.customer_name)?.trim().slice(0, 120) ?? null,
    customer_email: toEmail(parsed.customer_email),
    script_completed: parsed.script_completed === true,
  };
}

async function upsertSummary(supabase: Supabase, callId: string, orgId: string, parsed: ParsedCallSummary, model: string): Promise<CallSummary> {
  const values = {
    organization_id: orgId,
    summary: parsed.summary,
    key_points: parsed.key_points,
    customer_intent: parsed.customer_intent,
    objections: parsed.objections,
    questions: parsed.questions,
    next_action: parsed.next_action,
    outcome: parsed.outcome,
    llm_provider: 'anthropic',
    llm_model: model,
    generated_at: new Date().toISOString(),
  };
  const { data: existing } = await supabase.from('call_summaries').select('id').eq('call_id', callId).maybeSingle();
  if (existing) {
    const { data, error } = await supabase.from('call_summaries').update(values).eq('id', existing.id).select('*').single();
    if (error) throw error;
    return data as CallSummary;
  }
  const { data, error } = await supabase.from('call_summaries').insert({ call_id: callId, ...values }).select('*').single();
  if (error) throw error;
  return data as CallSummary;
}

/** Generates (or regenerates) the AI summary for one call from its
 * already-ingested transcript. A structural no-op when no LLM is
 * configured or when the transcript itself isn't ready - never a
 * fabricated summary either way. */
export async function generateCallSummary(callId: string): Promise<CallSummary | null> {
  if (!summaryProvider.isConfigured) return null;

  const supabase = getSupabaseAdmin();
  const { data: transcript } = await supabase.from('call_transcripts').select('*').eq('call_id', callId).maybeSingle();
  if (!transcript || transcript.status !== 'ready' || !transcript.full_text) return null;

  const messages = [
    { role: 'system' as const, content: SUMMARY_SYSTEM_PROMPT },
    { role: 'user' as const, content: `Transcript:\n\n${transcript.full_text}` },
  ];

  let parsed: ParsedCallSummary | null = null;
  let lastError: unknown = null;
  let model = SUMMARY_MODEL;
  for (let attempt = 0; attempt < 2 && !parsed; attempt += 1) {
    try {
      const result = await summaryProvider.generateText({ model: SUMMARY_MODEL, messages, temperature: 0.2, maxTokens: 700 });
      model = result.model || SUMMARY_MODEL;
      parsed = parseSummaryResponse(result.text);
    } catch (err) {
      lastError = err;
    }
  }

  if (!parsed) {
    // eslint-disable-next-line no-console
    console.error('generateCallSummary: LLM did not return a parseable summary after retry for call', callId, lastError);
    return null;
  }

  const summary = await upsertSummary(supabase, callId, transcript.organization_id, parsed, model);
  await applyEmailAfterCall(supabase, callId, parsed).catch((err) => {
    // eslint-disable-next-line no-console
    console.error('apply email after call failed for call', callId, err);
  });
  return summary;
}

/** The agent's own words that mean the script reached the application step
 * ("the secure application link will be sent to your email"). */
const APPLY_STEP = /\b(application|apply|applying) link\b|\blink (to|for) (apply|the application|your application)\b|\bsend (you )?(the |a |an |your )?(secure )?(application|apply|link)\b|\b(link|application)\b.{0,60}\b(sent|send|email(ed)?) (to )?(you|your email|that email|that address)\b|\bsent to (your|that) email\b/i;

export function reachedApplyStep(aiLines: string[]): boolean {
  return aiLines.some((l) => APPLY_STEP.test(l));
}

/** The apply email goes out right after the call (inbound or outbound) once
 * the script was completed: the summary says the caller went through the
 * conversation and agreed to the next step, and the agent actually said the
 * application link will be emailed. Short calls, screeners, voicemails and
 * "not interested" calls never get it (53 of 55 did by 23 Dec, when any Call
 * Connected call sent it).
 * - The email the caller gave on the call is saved to the lead. On a
 *   completed script it is the one used, even over an older imported address
 *   (kept in custom_fields.previous_email).
 * - An inbound caller who isn't a lead yet becomes one (by phone number), so
 *   they can be sent the link too. */
export async function applyEmailAfterCall(supabase: Supabase, callId: string, parsed: ParsedCallSummary): Promise<void> {
  const { data: call } = await supabase
    .from('calls')
    .select('id, organization_id, lead_id, direction, customer_number')
    .eq('id', callId)
    .maybeSingle();
  if (!call) return;

  const { data: aiSegments } = await supabase.from('call_transcript_segments').select('text').eq('call_id', callId).eq('speaker', 'ai');
  const reached = reachedApplyStep(((aiSegments ?? []) as Array<{ text: string }>).map((s) => s.text ?? ''));
  const { data: assigned } = await supabase.from('call_dispositions').select('dispositions(code)').eq('call_id', callId).maybeSingle();
  const code = ((assigned as { dispositions?: { code?: string } | null } | null)?.dispositions?.code ?? null) as string | null;
  const completed = parsed.script_completed && reached && !isNoConversationOutcome(code);

  let leadId = call.lead_id as string | null;
  if (!leadId && completed && call.direction === 'inbound') {
    leadId = await leadForInboundCaller(supabase, call, parsed);
  }
  if (!leadId) {
    // eslint-disable-next-line no-console
    if (completed) console.log(`apply link email for call ${callId}: no_lead`);
    return;
  }

  if (parsed.customer_email) {
    const { data: lead } = await supabase.from('leads').select('id, email, custom_fields').eq('id', leadId).maybeSingle();
    const current = ((lead?.email as string | null) ?? '').trim().toLowerCase();
    if (lead && current !== parsed.customer_email && (!current || completed)) {
      const fields = { ...((lead.custom_fields as Record<string, unknown>) ?? {}), email_source: 'call_transcript', email_source_call_id: callId };
      if (current) (fields as Record<string, unknown>).previous_email = current;
      let q = supabase.from('leads').update({ email: parsed.customer_email, custom_fields: fields }).eq('id', lead.id);
      // Not completed: only fill an empty address (imports store a missing email as '').
      if (!current) q = q.or('email.is.null,email.eq.');
      const { error } = await q;
      if (error) throw error;
    }
  }

  if (!completed) {
    // eslint-disable-next-line no-console
    console.log(`apply link email for call ${callId}: script_not_completed (summary=${parsed.script_completed}, apply_step=${reached}, disposition=${code})`);
    return;
  }

  const outcome = await sendApplyLinkEmailForCall(supabase, { id: call.id, organization_id: call.organization_id, lead_id: leadId }, null, {
    scriptCompleted: true,
  });
  if (outcome === 'sent' || outcome === 'already_sent') {
    // Conversation completed and the link is out: never auto-redial this
    // lead (a pending retry or a later campaign pass is cancelled).
    await supabase
      .from('campaign_leads')
      .update({ status: 'completed', final_disposition: 'APPLY_LINK_SENT', next_eligible_at: null })
      .eq('lead_id', leadId)
      .in('status', ['pending', 'retry_pending', 'failed', 'skipped']);
  }
  // eslint-disable-next-line no-console
  console.log(`apply link email for call ${callId} (${call.direction}): ${outcome}`);
}

/** Outcomes that are never a completed conversation, whatever the summary
 * says: a voicemail, no answer, a hang-up, "not interested", DNC, a dead
 * number or a wrong number never gets the apply email. */
export function isNoConversationOutcome(code: string | null): boolean {
  if (!code) return false;
  const c = code.toUpperCase();
  if (['VOICEMAIL', 'ANSWERING_MACHINE', 'NO_ANSWER', 'HUNG_UP', 'DNC', 'DISCONNECTED', 'NOT_IN_SERVICE', 'BUSY', 'FAILED'].includes(c)) return true;
  return /NOT_INTERESTED|WRONG_NUMBER|DO_NOT_CALL|DECLINED/.test(c);
}

/** Finds (by phone number) or creates the lead for an inbound caller who
 * completed the script, and links the call to it. */
async function leadForInboundCaller(
  supabase: Supabase,
  call: { id: string; organization_id: string; customer_number: string | null },
  parsed: ParsedCallSummary,
): Promise<string | null> {
  const phone = (call.customer_number ?? '').trim();
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) return null;
  const { data: existing } = await supabase
    .from('leads')
    .select('id')
    .eq('organization_id', call.organization_id)
    .eq('phone_normalized', phone)
    .limit(1)
    .maybeSingle();
  let leadId = (existing?.id as string | undefined) ?? null;
  if (!leadId) {
    const [first, ...rest] = (parsed.customer_name ?? '').split(/\s+/).filter(Boolean);
    const { data: created, error } = await supabase
      .from('leads')
      .insert({
        organization_id: call.organization_id,
        lead_list_id: null,
        first_name: first ?? '',
        last_name: rest.join(' '),
        email: parsed.customer_email ?? '',
        phone_original: phone,
        phone_normalized: phone,
        status: 'CONNECTED',
        custom_fields: { source: 'inbound_call', source_call_id: call.id },
      })
      .select('id')
      .single();
    if (error) throw error;
    leadId = created.id as string;
  }
  await supabase.from('calls').update({ lead_id: leadId }).eq('id', call.id).is('lead_id', null);
  return leadId;
}
