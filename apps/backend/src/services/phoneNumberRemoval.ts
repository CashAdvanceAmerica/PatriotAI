/**
 * Removes phone numbers from PatriotAI (never releases them at the
 * carrier). Call history keeps each number as text and campaign links are
 * cleared by the database (migration 73). Each number is also unregistered
 * from Vapi, best effort: a number Vapi no longer knows is fine.
 */
import type { FastifyBaseLogger } from 'fastify';
import type { getSupabaseAdmin } from '../lib/supabase.js';
import { getOrgVapiProvider } from './callOrigination.js';

type Supabase = ReturnType<typeof getSupabaseAdmin>;

export async function removePhoneNumbers(
  supabase: Supabase,
  orgId: string,
  rows: { id: string; vapi_phone_number_id?: string | null }[],
  log?: FastifyBaseLogger,
): Promise<number> {
  if (rows.length === 0) return 0;
  const ids = rows.map((r) => r.id);
  const { error } = await supabase.from('phone_numbers').delete().eq('organization_id', orgId).in('id', ids);
  if (error) throw error;

  const vapiIds = rows.map((r) => r.vapi_phone_number_id).filter((v): v is string => Boolean(v));
  if (vapiIds.length > 0) {
    try {
      const provider = await getOrgVapiProvider(supabase, orgId);
      for (const vapiId of vapiIds) {
        await provider?.deletePhoneNumber(vapiId).catch((err) => log?.warn({ err, vapiId }, 'Could not remove the number from Vapi'));
      }
    } catch (err) {
      log?.warn({ err }, 'Could not remove numbers from Vapi');
    }
  }
  return rows.length;
}
