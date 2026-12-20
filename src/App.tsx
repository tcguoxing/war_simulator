import { useCallback, useEffect, useState } from 'react';
import { Landing } from './components/Landing';
import { GameScreen } from './components/GameScreen';
import { HelpModal, type HelpTab } from './components/HelpModal';
import { DEFAULT_SETTINGS, type GameSettings } from './settings';
import { useGame } from './hooks/useGame';

export default function App() {
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [helpTab, setHelpTab] = useState<HelpTab | null>(null);
  const [muted, setMuted] = useState(false);
  const game = useGame();

  const startGame = useCallback(() => {
    setHelpTab(null);
    game.start(settings);
  }, [game, settings]);

  const rematch = useCallback(() => {
    game.start(settings);
  }, [game, settings]);

  const toggleSound = useCallback(() => {
    setMuted((value) => !value);
  }, []);

  // Landing keyboard shortcuts: F1 manual, Enter to commence.
  useEffect(() => {
    if (game.state) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'F1') {
        event.preventDefault();
        setHelpTab((current) => (current ? null : 'rules'));
        return;
      }
      if (event.key === 'Enter' && !helpTab) {
        const target = event.target as HTMLElement | null;
        if (target && ['BUTTON', 'A', 'TEXTAREA'].includes(target.tagName)) return;
        if (target instanceof HTMLInputElement && target.type !== 'radio') return;
        event.preventDefault();
        startGame();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game.state, helpTab, startGame]);

  if (game.state) {
    return (
      <GameScreen
        key={game.sessionId}
        game={game}
        state={game.state}
        muted={muted}
        onToggleSound={toggleSound}
        onLeave={game.leave}
        onRematch={rematch}
      />
    );
  }

  return (
    <>
      <Landing
        settings={settings}
        onChange={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
        onStart={startGame}
        onHelp={() => setHelpTab('rules')}
      />
      {helpTab && <HelpModal initialTab={helpTab} onClose={() => setHelpTab(null)} />}
    </>
  );
}
