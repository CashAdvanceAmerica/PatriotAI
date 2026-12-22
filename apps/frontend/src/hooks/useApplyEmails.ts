import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/apiClient';

export interface ApplyEmailItem {
  id: string;
  lead_id: string;
  lead_name: string | null;
  call_id: string | null;
  campaign_name: string | null;
  recipient_email: string;
  status: 'sending' | 'sent' | 'failed';
  error: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface ApplyEmailStats {
  sent: number;
  failed: number;
  sending: number;
  sent_today: number;
}

export function useApplyEmails() {
  return useQuery({
    queryKey: ['apply-emails'],
    queryFn: () => api.get<{ stats: ApplyEmailStats; items: ApplyEmailItem[] }>('/apply-emails'),
    refetchInterval: 30_000,
  });
}
