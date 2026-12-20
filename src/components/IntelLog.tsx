import { useEffect, useRef } from 'react';
import type { IntelEntry } from '../game';

interface IntelLogProps {
  intel: IntelEntry[];
}

const KIND_LABEL: Record<IntelEntry['kind'], string> = {
  system: '系统',
  intel: '情报',
  friendly: '我方',
  enemy: '敌方',
  combat: '战果',
  warning: '警报',
  success: '战果',
};

export function IntelLog({ intel }: IntelLogProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const countRef = useRef(intel.length);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (intel.length !== countRef.current) {
      countRef.current = intel.length;
      el.scrollTop = el.scrollHeight;
    }
  }, [intel.length]);

  return (
    <section className="panel intel" aria-labelledby="intel-title">
      <header className="panel-head">
        <div className="panel-head__title">
          <span className="panel-head__mark" aria-hidden="true" />
          <h2 id="intel-title">情报日志</h2>
          <span className="panel-head__en">FIELD INTELLIGENCE</span>
        </div>
        <span className="panel-head__side intel__live">
          <span className="live-dot" aria-hidden="true" />
          实时 · {intel.length}
        </span>
      </header>
      <div className="intel__scroll" ref={scrollRef} role="log" aria-live="polite" aria-relevant="additions" aria-label="战场情报与战报">
        {intel.length === 0 ? (
          <p className="intel__empty">等待第一条战场情报……</p>
        ) : (
          intel.map((entry) => (
            <article key={entry.id} className={`intel-row intel-row--${entry.kind}`}>
              <div className="intel-row__meta">
                <span className="intel-row__time tnum">{entry.clock}</span>
                <span className="intel-row__phase">{entry.phase}</span>
              </div>
              <div className="intel-row__body">
                {entry.kind === 'warning' && <span className="intel-row__kind">{KIND_LABEL[entry.kind]}</span>}
                <p>{entry.text}</p>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
