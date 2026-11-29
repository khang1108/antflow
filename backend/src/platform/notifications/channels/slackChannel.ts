import { assertAllowedUrl, boundedFetch, EgressError, type FetchFn } from '../../../core/http/boundedFetch';
import type { NotificationChannel, NotificationMessage } from '../notifications.outbox';

export const SLACK_WEBHOOK_HOST = 'hooks.slack.com';
const SLACK_TIMEOUT_MS = 10_000;
const SLACK_MAX_RESPONSE_BYTES = 16 * 1024;

export interface SlackChannelOptions {
  /** Incoming-webhook URL. A secret: it never appears in errors, logs or audit payloads. */
  webhookUrl: string;
  /** Absolute web-app origin used to turn the relative deep link into a clickable one. */
  webAppUrl?: string;
  fetchImpl?: FetchFn;
}

/** Slack mrkdwn needs only &, < and > escaped; this also stops `<!channel>` style mentions. */
function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const SEVERITY_ICON: Record<NotificationMessage['severity'], string> = {
  CRITICAL: ':red_circle:',
  HIGH: ':large_orange_circle:',
  MEDIUM: ':large_yellow_circle:',
  LOW: ':white_circle:',
};

export function formatSlackText(msg: NotificationMessage, webAppUrl?: string): string {
  const link = webAppUrl && msg.deepLink.startsWith('/') ? `${webAppUrl.replace(/\/+$/, '')}${msg.deepLink}` : null;
  const title = escapeSlack(msg.title);
  const heading = link ? `<${link}|${title}>` : `*${title}*`;
  return `${SEVERITY_ICON[msg.severity]} *${msg.severity}* · ${msg.eventKind.replace(/_/g, ' ')}\n${heading}\n${escapeSlack(msg.summary)}`;
}

/**
 * Slack incoming webhook (default adapter for every `slack` / `slack:<name>` channel id).
 * The URL is validated once, up front: HTTPS, host exactly hooks.slack.com, /services/ path.
 */
export function createSlackChannel(options: SlackChannelOptions): NotificationChannel {
  let url: URL;
  try {
    url = assertAllowedUrl(options.webhookUrl, [SLACK_WEBHOOK_HOST]);
  } catch (error) {
    // assertAllowedUrl messages name only the host, never the path (which carries the token).
    throw new EgressError(`Slack webhook rejected: ${error instanceof Error ? error.message : 'invalid URL'}`);
  }
  if (!url.pathname.startsWith('/services/')) throw new EgressError('Slack webhook rejected: not an incoming-webhook path');
  const webhook = url.toString();

  return {
    id: 'slack',
    kind: 'slack',
    async send(msg) {
      if (msg.channelKind !== 'slack') throw new Error('Invalid Slack destination');
      const res = await boundedFetch(
        webhook,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: formatSlackText(msg, options.webAppUrl), unfurl_links: false, unfurl_media: false }),
        },
        { allowedHosts: [SLACK_WEBHOOK_HOST], timeoutMs: SLACK_TIMEOUT_MS, maxResponseBytes: SLACK_MAX_RESPONSE_BYTES, fetchFn: options.fetchImpl },
      );
      if (!res.ok) throw new Error(`Slack webhook delivery failed (${res.status})`);
    },
  };
}
