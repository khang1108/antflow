import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { SetActive, SetOutcome, ClearActive } from './types';
import { payloadNumber, payloadString } from './eventValues';

export function applyIntakeActivity(
  event: IncidentStreamEvent,
  atMs: number,
  setActive: SetActive,
  setOutcome: SetOutcome,
  clearActive: ClearActive,
): boolean {
  const payload = event.payload;
  switch (event.eventType) {
    case 'INCIDENT_OPENED':
      setActive(
        'Arbiter',
        'meeting',
        'Opening incident & briefing team',
        atMs,
        'arbiter',
        'arbiter-holo-01',
      );
      return true;
    case 'ADVISORY_RECEIVED':
      setOutcome('threat-intel-digest', 'completed', 'Advisory ingested', atMs, 'intel');
      return true;
    case 'RUNTIME_DETECTION':
      setActive(
        'anomaly-triage',
        'working',
        'Triaging anomalous gateway traffic',
        atMs,
        'intel',
      );
      return true;
    case 'HUNT_COMPLETED': {
      const matches = payloadNumber(payload, 'matchCount');
      setOutcome(
        'anomaly-triage',
        'completed',
        matches > 0 ? `Hunt found ${matches} prior match(es)` : 'Historical hunt clean',
        atMs,
        'intel',
      );
      return true;
    }
    case 'EXPOSURE_ASSESSED': {
      const affected =
        payload?.affected === true || payloadString(payload, 'outcome') === 'affected';
      if (affected) {
        setActive(
          'anomaly-triage',
          'meeting',
          'Triaging affected target',
          atMs,
          'intel',
        );
      } else {
        setOutcome(
          'anomaly-triage',
          'completed',
          'Exposure assessed',
          atMs,
          'intel',
        );
      }
      return true;
    }
    case 'REACHABILITY_ASSESSED':
    case 'CODE_GRAPH_BUILT':
    case 'THREAT_MODEL_READY':
      setOutcome(
        'surface-mapper',
        'completed',
        event.eventType === 'THREAT_MODEL_READY'
          ? 'Threat model hypotheses ready'
          : 'Reachability paths mapped',
        atMs,
        'red',
      );
      clearActive('anomaly-triage');
      clearActive('Arbiter');
      return true;
    case 'NODE_STARTED': {
      const step = payloadString(payload, 'step');
      if (step === 'exploit') {
        setActive(
          'Red Team',
          'working',
          'Preparing exploit proof',
          atMs,
          'red',
        );
      } else if (step === 'engagement') {
        setActive(
          'Blue Team',
          'collaborating',
          'Entering Red ↔ Blue engagement',
          atMs,
          'blue',
          'blue-seat-01',
        );
        setActive(
          'Red Team',
          'collaborating',
          'Preparing bypass variants',
          atMs,
          'red',
          'red-console-01',
        );
        setActive(
          'Arbiter',
          'meeting',
          'Overseeing adversarial duel',
          atMs,
          'arbiter',
          'arbiter-holo-01',
        );
      }
      return true;
    }
  }
  return false;
}
