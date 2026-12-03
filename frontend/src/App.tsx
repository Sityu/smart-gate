import { scenarios } from './demo';
import type { Scenario } from './demo';
import { useGateDemo } from './useGateDemo';
import { GateScreen } from './GateScreen';
import type { UserDisplay } from './GateScreen';
import LiveApp from './LiveApp';

function DemoScreen({
  scenario,
  user,
  lastOpenedAt,
}: {
  scenario: Scenario;
  user?: UserDisplay;
  lastOpenedAt?: string;
}) {
  const gate = useGateDemo(scenario);
  return <GateScreen gate={gate} user={user} lastOpenedAt={lastOpenedAt} />;
}

export default function App({
  user,
  lastOpenedAt,
  mode = 'demo',
}: {
  user?: UserDisplay;
  lastOpenedAt?: string;
  mode?: 'demo' | 'live';
}) {
  // Keep developer scenarios out of the control interface.
  const requested = new URLSearchParams(window.location.search).get('scenario');
  const scenario =
    requested && Object.hasOwn(scenarios, requested)
      ? (requested as Scenario)
      : 'fresh';

  return (
    <div className="app-shell">
      {mode === 'live' ? (
        <LiveApp />
      ) : (
        <DemoScreen
          key={scenario}
          scenario={scenario}
          user={user}
          lastOpenedAt={lastOpenedAt}
        />
      )}
    </div>
  );
}
