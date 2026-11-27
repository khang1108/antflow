import { describe, expect, it, vi } from 'vitest';
import type { NotificationMessage } from '../notifications.outbox';
import { createSlackChannel, formatSlackText } from './slackChannel';

const SECRET_PATH = '/services/T000/B000/sEcReTtOkEn123';
const WEBHOOK = `https://hooks.slack.com${SECRET_PATH}`;

const msg: NotificationMessage = {
  id: 'ntf_1',
  orgId: 'org_1',
  incidentId: 'inc_1',
  eventKind: 'containment_activated',
  channelId: 'slack:alerts',
  channelKind: 'slack',
  severity: 'CRITICAL',
  title: 'Prototype pollution <!channel> on /me/preferences',
  summary: 'Gateway blocks PATCH /me/preferences & friends',
  deepLink: '/incidents/inc_1',
};

describe('I-9 — Slack adapter: allowlisted URL only, webhook URL never leaks', () => {
  it('refuses non-Slack hosts, HTTP, look-alike hosts and non-webhook paths at construction, before any fetch', () => {
    const fetchImpl = vi.fn<typeof fetch>();
    for (const webhookUrl of [
      `http://hooks.slack.com${SECRET_PATH}`,
      `https://hooks.slack.com.evil.example${SECRET_PATH}`,
      `https://evil.example${SECRET_PATH}`,
      'https://hooks.slack.com/api/chat.postMessage',
      `https://user:pw@hooks.slack.com${SECRET_PATH}`,
      'not-a-url',
    ]) {
      let message = '';
      try {
        createSlackChannel({ webhookUrl, fetchImpl });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/Slack webhook rejected/);
      expect(message).not.toContain('sEcReTtOkEn123');
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('delivery failures, timeouts and redirects never include the webhook URL', async () => {
    const failures: Array<typeof fetch> = [
      async () => new Response('invalid_token', { status: 403 }),
      async () => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }),
      async () => { throw new TypeError(`fetch failed for ${WEBHOOK}`); },
    ];
    for (const fetchImpl of failures) {
      const channel = createSlackChannel({ webhookUrl: WEBHOOK, fetchImpl });
      const error = await channel.send(msg).then(() => null, (e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain('sEcReTtOkEn123');
      expect((error as Error).message).not.toContain(SECRET_PATH);
    }
  });

  it("posts escaped text with redirect: 'error' to the webhook and links back to the incident", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('ok', { status: 200 }));
    await createSlackChannel({ webhookUrl: WEBHOOK, webAppUrl: 'https://antflow.example/', fetchImpl }).send(msg);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(WEBHOOK);
    expect(init?.redirect).toBe('error');
    const text = (JSON.parse(String(init?.body)) as { text: string }).text;
    expect(text).toContain('<https://antflow.example/incidents/inc_1|');
    expect(text).toContain('&lt;!channel&gt;');
    expect(text).not.toContain('<!channel>');
    expect(text).toContain('&amp; friends');
    expect(formatSlackText(msg)).toContain('*Prototype pollution');
  });
});
