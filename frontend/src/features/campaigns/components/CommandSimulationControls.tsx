import { useSyncExternalStore } from 'react';
import { Button } from '@/shared/ui/Button';
import { REGRESSION_SCENARIOS } from '@/features/playbooks/data/demoPlaybooks';
import { INVARIANT_SCENARIOS } from '../data/demoInvariants';
import { DEMO_ACTORS, DEMO_COMMAND_SCENARIOS, type DemoActorKey, type DemoCampaignCommandPort } from '../data/demoCampaignCommands';

export function CommandSimulationControls({ port }: { port: DemoCampaignCommandPort }) {
  const state = useSyncExternalStore(port.subscribe, port.getSnapshot, port.getSnapshot);
  return (
    <details className="campaign-command-simulation">
      <summary>Demo command simulation</summary>
      <p>These personas/outcomes are simulation inputs, not changes to your real account, IAM or worker grants.</p>
      <label>Simulation actor<select aria-label="Simulation actor" value={state.actorKey} onChange={(event) => {
        const actor = (Object.keys(DEMO_ACTORS) as DemoActorKey[]).find((key) => key === event.target.value);
        if (actor) port.configure({ actor });
      }}>{Object.entries(DEMO_ACTORS).map(([key, actor]) => <option key={key} value={key}>{actor.label}</option>)}</select></label>
      <label>Simulation response<select aria-label="Simulation response" value={state.scenario} onChange={(event) => {
        const scenario = DEMO_COMMAND_SCENARIOS.find((value) => value === event.target.value);
        if (scenario) port.configure({ scenario });
      }}>{DEMO_COMMAND_SCENARIOS.map((scenario) => <option key={scenario} value={scenario}>{scenario}</option>)}</select></label>
      <label>Invariant preview scenario<select aria-label="Invariant preview scenario" value={state.invariantScenario} onChange={(event) => {
        const invariantScenario = INVARIANT_SCENARIOS.find((value) => value === event.target.value);
        if (invariantScenario) port.configure({ invariantScenario });
      }}>{INVARIANT_SCENARIOS.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label>Skill regression simulation<select aria-label="Skill regression simulation" value={state.regressionScenario} onChange={(event) => {
        const regressionScenario = REGRESSION_SCENARIOS.find((value) => value === event.target.value);
        if (regressionScenario) port.configure({ regressionScenario });
      }}>{REGRESSION_SCENARIOS.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <Button size="xs" variant="secondary" disabled={state.pendingCount === 0} onClick={() => port.resolvePending()}>Resolve pending demo request</Button>
    </details>
  );
}
