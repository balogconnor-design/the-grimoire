import { useState, type ReactNode } from 'react';
import {
  changeCasts, changeCommanderDamage, cmdKey, commanderTax, LETHAL_COMMANDER_DAMAGE, setEliminated, type Game, type Player,
} from '../lib/game';

type Apply = (fn: (g: Game) => Game) => void;
export type ToolTab = 'damage';

/** Small −/value/+ control used throughout the panel tools. */
export function Stepper({ label, value, onStep, suffix, danger }: { label: string; value: number; onStep: (d: number) => void; suffix?: ReactNode; danger?: boolean }) {
  return (
    <div className={`life-stepper ${danger ? 'danger' : ''}`}>
      <span className="life-stepper-label truncate">{label}</span>
      <button className="life-step-btn" aria-label={`${label} minus 1`} onClick={() => onStep(-1)}>−</button>
      <span className="life-step-value">{value}{suffix}</span>
      <button className="life-step-btn" aria-label={`${label} plus 1`} onClick={() => onStep(1)}>+</button>
    </div>
  );
}

/** Opposing commanders: a player with none still deals commander damage as "<name>'s commander". */
const sourcesFor = (game: Game, target: Player) =>
  game.players.filter((p) => p.id !== target.id).flatMap((p) =>
    (p.commanders.length ? p.commanders : [{ id: '', name: `${p.name}'s commander` }]).map((c, i) => ({ player: p, index: i, name: c.name })));

/** The bar along the bottom of a panel, and the tools window it opens (turned with the panel). */
export function PlayerTools({ game, player: p, apply }: { game: Game; player: Player; apply: Apply }) {
  const [open, setOpen] = useState<ToolTab | null>(null);
  const lethal = sourcesFor(game, p).filter((s) => (p.cmdDamage[cmdKey(s.player.id, s.index)] ?? 0) >= LETHAL_COMMANDER_DAMAGE);
  const maxCmd = Math.max(0, ...Object.values(p.cmdDamage));
  const casts = p.casts.reduce((a, b) => a + b, 0);

  return (
    <>
      <div className="life-bar">
        <button className="life-chip" onClick={() => setOpen('damage')} aria-label={`${p.name}: commander damage and tax`}>
          ⚔ {maxCmd > 0 ? maxCmd : ''}{casts > 0 ? ` · Tax ${p.casts.map(commanderTax).join('/')}` : ''}
        </button>
      </div>
      {lethal.length > 0 && !p.eliminated && (
        <div className="life-lethal" role="alert">
          <span>21 commander damage from {lethal.map((s) => s.name).join(', ')}</span>
          <button className="btn btn-sm btn-danger" onClick={() => apply((g) => setEliminated(g, p.id, true))}>Eliminate</button>
        </div>
      )}
      {open && (
        <div className="life-tools" role="dialog" aria-label={`${p.name}: tools`}>
          <div className="life-tools-head">
            <b className="truncate">{p.name}</b>
            <button className="life-tools-close" onClick={() => setOpen(null)} aria-label="Close">×</button>
          </div>
          <div className="life-tools-body">
            <DamageTab game={game} player={p} apply={apply} />
          </div>
        </div>
      )}
    </>
  );
}

function DamageTab({ game, player: p, apply }: { game: Game; player: Player; apply: Apply }) {
  const sources = sourcesFor(game, p);
  return (
    <>
      <h4>Commander damage taken</h4>
      <p className="life-tools-note">Also changes life. 21 from one commander is lethal.</p>
      {sources.map((s) => {
        const n = p.cmdDamage[cmdKey(s.player.id, s.index)] ?? 0;
        return (
          <Stepper key={`${s.player.id}:${s.index}`} label={s.name} value={n} danger={n >= LETHAL_COMMANDER_DAMAGE}
            onStep={(d) => apply((g) => changeCommanderDamage(g, p.id, s.player.id, s.index, d))} />
        );
      })}
      {p.commanders.length > 0 && (
        <>
          <h4>Commander tax</h4>
          <p className="life-tools-note">Casts from the command zone. Tax is {'{2}'} for each earlier cast.</p>
          {p.commanders.map((c, i) => {
            const n = p.casts[i] ?? 0;
            return <Stepper key={c.id + i} label={c.name} value={n} suffix={<span className="life-tax"> · tax {commanderTax(n)}</span>} onStep={(d) => apply((g) => changeCasts(g, p.id, i, d))} />;
          })}
        </>
      )}
      <div className="life-tools-actions">
        {p.eliminated
          ? <button className="btn btn-sm" onClick={() => apply((g) => setEliminated(g, p.id, false))}>Bring back into the game</button>
          : <button className="btn btn-sm btn-danger-outline" onClick={() => apply((g) => setEliminated(g, p.id, true))}>Eliminate {p.name}</button>}
      </div>
    </>
  );
}
