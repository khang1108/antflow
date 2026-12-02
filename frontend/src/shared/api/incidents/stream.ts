import { apiConfig } from '@/shared/config/apiConfig';
import { getStoredBrowserToken } from '@/shared/auth/authClient';
import { incidentStreamEventSchema, type IncidentStreamEvent } from './responseSchemas';

export function streamEvents(
    id: string,
    cursor: number,
    onEvent: (event: IncidentStreamEvent) => void,
    onError?: (err: Error) => void,
  ): () => void {
    const controller = new AbortController();
    const baseUrl = apiConfig.baseUrl.replace(/\/+$/, '');
    const token = getStoredBrowserToken();
    const url = `${baseUrl}/security/incidents/${encodeURIComponent(id)}/events?cursor=${cursor}`;

    void (async () => {
      try {
        const response = await fetch(url, {
          headers: {
            Accept: 'text/event-stream',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          throw new Error(`Incident SSE failed (${response.status})`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const dataLine = frame
              .split('\n')
              .find((line) => line.startsWith('data:'));
            if (!dataLine) continue;
            const jsonText = dataLine.slice(5).trim();
            if (!jsonText) continue;
            try {
              const parsed = incidentStreamEventSchema.parse(JSON.parse(jsonText));
              onEvent(parsed);
            } catch {
              // Ignore malformed SSE frames
            }
          }
        }
      } catch (err) {
        if (!controller.signal.aborted && onError) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    })();

    return () => controller.abort();
  }
