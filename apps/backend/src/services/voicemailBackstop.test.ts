import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase.js';

vi.mock('../lib/supabase.js', () => ({ getSupabaseAdmin: () => fake.supabase }));

const fake = createFakeSupabase();
const provider = {
  getCall: vi.fn(),
  endCall: vi.fn(),
  say: vi.fn(),
};

vi.mock('../lib/orchestration/resolveProvider.js', () => ({ resolveProviderForCall: async () => provider }));

const { isVoicemailGreeting, handleVoicemailBackstop, checkForVoicemail, noteCallerSpeech, resetVoicemailWatches } = await import('./voicemailBackstop.js');

function seedCall(overrides: Record<string, unknown> = {}) {
  const call = {
    id: `call-${Math.random()}`,
    organization_id: 'org-1',
    engine: 'vapi',
    vapi_call_id: 'vapi-1',
    status: 'in_progress',
    direction: 'outbound',
    campaign_id: null as string | null,
    ...overrides,
  };
  fake.tables.calls.push(call);
  return call;
}

describe('voicemailBackstop', () => {
  beforeEach(() => {
    fake.tables.calls.length = 0;
    fake.tables.call_events.length = 0;
    fake.tables.campaigns.length = 0;
    provider.getCall.mockReset();
    provider.endCall.mockReset();
    provider.say.mockReset();
    resetVoicemailWatches();
  });

  it('recognizes voicemail greetings and not ordinary answers', () => {
    for (const text of [
      "Hi, you've reached John. Please leave a message after the tone.",
      'The person you are trying to reach is not available.',
      'Your call has been forwarded to an automated voice messaging system.',
      "Sorry I can't take your call right now.",
      'Please record your message.',
      'The mailbox is full.',
      "I'm not available right now, I'll get back to you.",
      'At the tone, please record your message.',
    ]) {
      expect(isVoicemailGreeting(text)).toBe(true);
    }
    for (const text of ['Hello?', "I'm good, who is this?", 'Yes, this is Alex.', 'Not interested, thanks.', 'Can you call me later?']) {
      expect(isVoicemailGreeting(text)).toBe(false);
    }
  });

  it('marks the call as voicemail and hangs up when no message is configured', async () => {
    const call = seedCall();
    provider.getCall.mockResolvedValue({ status: 'in-progress', raw: {} });
    expect(await handleVoicemailBackstop(fake.supabase as any, call.id)).toBe('ended');
    expect(provider.say).not.toHaveBeenCalled();
    expect(provider.endCall).toHaveBeenCalledWith('vapi-1');
    expect(fake.tables.call_events.some((e: any) => e.call_id === call.id && e.event_type === 'call.amd_detected')).toBe(true);
    expect(fake.tables.calls.find((c: any) => c.id === call.id)?.status).toBe('voicemail');
    // Only real columns are written onto the call (an unknown one made the
    // real database reject the update and the hang-up never happened).
    expect(Object.keys(fake.tables.calls.find((c: any) => c.id === call.id)!)).not.toContain('detected_by');
  });

  it("leaves the campaign's voicemail script, then hangs up", async () => {
    vi.useFakeTimers();
    try {
      fake.tables.campaigns.push({ id: 'camp-1', voicemail_detection_enabled: true, leave_voicemail: true, voicemail_message: 'Please call us back.' });
      const call = seedCall({ campaign_id: 'camp-1' });
      provider.getCall.mockResolvedValue({ status: 'in-progress', raw: {} });
      provider.say.mockResolvedValue(undefined);
      const done = handleVoicemailBackstop(fake.supabase as any, call.id);
      await vi.runAllTimersAsync();
      expect(await done).toBe('ended');
      expect(provider.say).toHaveBeenCalledWith('vapi-1', 'Please call us back.', { interruptionsEnabled: false, endCallAfterSpoken: true });
      expect(provider.say.mock.invocationCallOrder[0]).toBeLessThan(provider.endCall.mock.invocationCallOrder[0]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('just hangs up when the campaign has no voicemail script', async () => {
    fake.tables.campaigns.push({ id: 'camp-2', voicemail_detection_enabled: true, leave_voicemail: false, voicemail_message: 'unused' });
    const call = seedCall({ campaign_id: 'camp-2' });
    provider.getCall.mockResolvedValue({ status: 'in-progress', raw: {} });
    expect(await handleVoicemailBackstop(fake.supabase as any, call.id)).toBe('ended');
    expect(provider.say).not.toHaveBeenCalled();
    expect(provider.endCall).toHaveBeenCalledWith('vapi-1');
  });

  it("doesn't leave the script twice when Vapi is already leaving it", async () => {
    fake.tables.campaigns.push({ id: 'camp-3', voicemail_detection_enabled: true, leave_voicemail: true, voicemail_message: 'Hi, this is Ashton from Motor Vehicle Accident Helpline.' });
    const call = seedCall({ campaign_id: 'camp-3' });
    expect(await handleVoicemailBackstop(fake.supabase as any, call.id, ['Hi, this is Ashton from Motor Vehicle Accident Helpline, please call back.'])).toBe('skipped');
    expect(provider.endCall).not.toHaveBeenCalled();
  });

  it('does nothing once Vapi has already ended the call', async () => {
    const call = seedCall();
    provider.getCall.mockResolvedValue({ status: 'ended', raw: {} });
    expect(await handleVoicemailBackstop(fake.supabase as any, call.id)).toBe('skipped');
    expect(provider.endCall).not.toHaveBeenCalled();
  });

  it('only acts on the first lines of the other side, early in the call', async () => {
    vi.useFakeTimers();
    try {
      provider.getCall.mockResolvedValue({ status: 'in-progress', raw: {} });
      // Late in the call - a real conversation mentioning voicemail.
      const late = seedCall();
      checkForVoicemail(fake.supabase as any, late, 'caller', 'I got your voicemail yesterday.', 60);
      // After three ordinary lines.
      const talked = seedCall();
      for (const line of ['Hello?', 'Yes.', 'Go on.']) checkForVoicemail(fake.supabase as any, talked, 'caller', line, 5);
      checkForVoicemail(fake.supabase as any, talked, 'caller', 'Leave a message for my wife.', 20);
      // The AI saying it never counts.
      const aiOnly = seedCall();
      checkForVoicemail(fake.supabase as any, aiOnly, 'ai', 'Please leave a message.', 2);
      await vi.runAllTimersAsync();
      expect(provider.endCall).not.toHaveBeenCalled();

      const vm = seedCall();
      checkForVoicemail(fake.supabase as any, vm, 'caller', 'You have reached the voicemail of Alex.', 4);
      checkForVoicemail(fake.supabase as any, vm, 'caller', 'Please leave a message after the beep.', 7);
      await vi.runAllTimersAsync();
      expect(provider.endCall).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('voicemailBackstop - call already ended by Vapi', () => {
  it('treats "Not Active" as already handled, not an error', async () => {
    provider.endCall.mockReset();
    provider.getCall.mockReset();
    fake.tables.campaigns.push({ id: 'camp-na', voicemail_detection_enabled: true, leave_voicemail: true, voicemail_message: 'Please call us back.' });
    const call = seedCall({ campaign_id: 'camp-na' });
    provider.getCall.mockResolvedValue({ status: 'in-progress', raw: {} });
    provider.say.mockRejectedValue(new Error('Vapi say control message failed (400): {"error":"Call `x` Not Active."}'));
    expect(await handleVoicemailBackstop(fake.supabase as any, call.id)).toBe('skipped');
    expect(provider.endCall).not.toHaveBeenCalled();
    provider.say.mockReset();
  });
});

describe('voicemailBackstop - voicemail script placeholders', () => {
  it('fills {{agent_name}} with the voice the call used', async () => {
    provider.endCall.mockReset();
    provider.say.mockReset();
    provider.getCall.mockReset();
    vi.useFakeTimers();
    try {
      (fake.tables as any).voices.push({ id: 'voice-ray', name: 'Ray - Conversationalist' });
      fake.tables.campaigns.push({ id: 'camp-tpl', voicemail_detection_enabled: true, leave_voicemail: true, voicemail_message: 'Hi, this is {{agent_name}}. Please call us back.' });
      const call = seedCall({ campaign_id: 'camp-tpl', voice_id: 'voice-ray' });
      provider.getCall.mockResolvedValue({ status: 'in-progress', raw: {} });
      provider.say.mockResolvedValue(undefined);
      const done = handleVoicemailBackstop(fake.supabase as any, call.id);
      await vi.runAllTimersAsync();
      expect(await done).toBe('ended');
      expect(provider.say).toHaveBeenCalledWith('vapi-1', 'Hi, this is Ray. Please call us back.', { interruptionsEnabled: false, endCallAfterSpoken: true });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('voicemailBackstop - carrier voicemail systems that keep talking', () => {
  it('waits for the system to go quiet before leaving the script', async () => {
    provider.endCall.mockReset();
    provider.say.mockReset();
    provider.getCall.mockReset();
    resetVoicemailWatches();
    vi.useFakeTimers();
    try {
      fake.tables.campaigns.push({ id: 'camp-ivr', voicemail_detection_enabled: true, leave_voicemail: true, voicemail_message: 'Please call us back.' });
      const call = seedCall({ campaign_id: 'camp-ivr' });
      provider.getCall.mockResolvedValue({ status: 'in-progress', raw: {} });
      provider.say.mockResolvedValue(undefined);
      checkForVoicemail(fake.supabase as any, call, 'caller', 'Your call has been forwarded to an automated voice messaging system.', 3);
      checkForVoicemail(fake.supabase as any, call, 'caller', 'At the tone, please record your message.', 6);
      // The system keeps going for another few seconds.
      for (let i = 0; i < 8; i += 1) {
        await vi.advanceTimersByTimeAsync(1000);
        noteCallerSpeech(call.id, 'caller');
      }
      checkForVoicemail(fake.supabase as any, call, 'caller', 'When you have finished recording, you may hang up or press 1 for more options. To send a fax, press 4 now.', 14);
      expect(provider.say).not.toHaveBeenCalled();
      await vi.runAllTimersAsync();
      expect(provider.say).toHaveBeenCalledWith('vapi-1', 'Please call us back.', { interruptionsEnabled: false, endCallAfterSpoken: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts the call as handled when Vapi hangs up by itself after the script', async () => {
    provider.endCall.mockReset();
    provider.say.mockReset();
    provider.getCall.mockReset();
    vi.useFakeTimers();
    try {
      fake.tables.campaigns.push({ id: 'camp-auto-end', voicemail_detection_enabled: true, leave_voicemail: true, voicemail_message: 'Please call us back.' });
      const call = seedCall({ campaign_id: 'camp-auto-end' });
      provider.getCall.mockResolvedValue({ status: 'in-progress', raw: {} });
      provider.say.mockResolvedValue(undefined);
      provider.endCall.mockRejectedValue(new Error('Call Not Active.'));
      const done = handleVoicemailBackstop(fake.supabase as any, call.id);
      await vi.runAllTimersAsync();
      expect(await done).toBe('ended');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('voicemailBackstop - call screeners and name greetings', () => {
  beforeEach(() => {
    fake.tables.calls.length = 0;
    fake.tables.call_events.length = 0;
    fake.tables.campaigns.length = 0;
    provider.getCall.mockReset();
    provider.endCall.mockReset();
    provider.say.mockReset();
    resetVoicemailWatches();
  });

  it('tells screeners apart from voicemail greetings', async () => {
    const { isCallScreener } = await import('./voicemailBackstop.js');
    for (const text of [
      'Hello, please say your name and Google Voice will try to connect you.',
      'Please state your name after the tone and I will see if this person is available.',
      "Record your name and reason for calling, and I'll see if they're available.",
      'The person you are calling is using a screening service.',
    ]) {
      expect(isCallScreener(text)).toBe(true);
      expect(isVoicemailGreeting(text)).toBe(false);
    }
    for (const text of [
      'Brenda Albitre is not available. Please leave a message after the tone.',
      'Brenda Albitre.',
      "You've reached Brenda Albitre.",
      'Is not available.',
    ]) {
      expect(isCallScreener(text)).toBe(false);
    }
    expect(isVoicemailGreeting('Brenda Albitre is not available.')).toBe(true);
    expect(isVoicemailGreeting("You've reached Brenda Albitre.")).toBe(true);
  });

  it("says the agent's name to a screener, waits, then leaves the voicemail if it goes to voicemail", async () => {
    vi.useFakeTimers();
    try {
      fake.tables.campaigns.push({ id: 'camp-scr', leave_voicemail: true, voicemail_message: 'Please call Patriot Finance back.' });
      fake.tables.ai_agents.push({ id: 'agent-r', name: 'Ronnie' });
      fake.tables.leads.push({ id: 'lead-b', first_name: 'Brenda', last_name: 'Albitre' });
      fake.tables.organizations.push({ id: 'org-1', name: 'PatriotFinance' });
      const call = seedCall({ campaign_id: 'camp-scr', ai_agent_id: 'agent-r', lead_id: 'lead-b' });
      provider.getCall.mockResolvedValue({ status: 'in-progress', raw: {} });
      provider.say.mockResolvedValue(undefined);
      process.env.EMAIL_COMPANY_NAME = 'Patriot Finance';

      checkForVoicemail(fake.supabase as any, call, 'caller', 'Hello, please say your name and Google Voice will try to connect you.', 3);
      await vi.advanceTimersByTimeAsync(6000);
      expect(provider.say).toHaveBeenCalledWith('vapi-1', 'Hi, this is Ronnie from Patriot Finance, calling for Brenda Albitre.', { interruptionsEnabled: false, endCallAfterSpoken: false });
      expect(provider.endCall).not.toHaveBeenCalled();

      // Nobody picks up: the screener hands over to voicemail, late in the call.
      checkForVoicemail(fake.supabase as any, call, 'caller', 'The person you are calling is not available. Please leave a message after the tone.', 50);
      await vi.runAllTimersAsync();
      expect(provider.say).toHaveBeenLastCalledWith('vapi-1', 'Please call Patriot Finance back.', { interruptionsEnabled: false, endCallAfterSpoken: true });
    } finally {
      delete process.env.EMAIL_COMPANY_NAME;
      vi.useRealTimers();
    }
  });

  it("doesn't speak for the AI when it already answered the screener", async () => {
    vi.useFakeTimers();
    try {
      const call = seedCall();
      provider.getCall.mockResolvedValue({ status: 'in-progress', raw: {} });
      checkForVoicemail(fake.supabase as any, call, 'caller', 'Please say your name and Google Voice will try to connect you.', 3);
      checkForVoicemail(fake.supabase as any, call, 'ai', 'Hi, this is Ronnie from Patriot Finance.', 4);
      await vi.runAllTimersAsync();
      expect(provider.say).not.toHaveBeenCalled();
      expect(provider.endCall).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('screener-only calls', () => {
  it('are calls where only the screener spoke', async () => {
    const { screenerOnlyCall } = await import('../lib/callScreener.js');
    expect(screenerOnlyCall(['Calling.', "I'll see if this person is available."])).toBe(true);
    expect(screenerOnlyCall(["I'll see if this person is available.", 'And reason for calling.'])).toBe(true);
    expect(screenerOnlyCall(["I'll see if this person is available.", 'Hello? Who is this?'])).toBe(false);
    expect(screenerOnlyCall(['Hello?', 'Yes, this is Brenda.'])).toBe(false);
    expect(screenerOnlyCall([])).toBe(false);
    // Google Call Assist, sentence split across lines, person declined.
    expect(screenerOnlyCall(["Unfortunately, the person you're calling cannot", 'take your call right now. Have a nice day.', "I'm call assist by Google, recording this call for the person you're trying to reach."])).toBe(true);
    expect(screenerOnlyCall(["I'll see if this person is available.", 'Yes hello this is Mark speaking'])).toBe(false);
  });
});
