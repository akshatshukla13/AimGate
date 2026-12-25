import Rich from './Rich.jsx';
import { Icon } from './ui.jsx';

/** One answer option. `revealed` colours it right or wrong. */
export default function Choice({ option, selected, correct, revealed, marked, onClick }) {
  const good = revealed && correct;
  const bad = revealed && marked && selected && !correct;
  const box = good ? 'border-primary bg-primary-container/15 text-primary'
    : bad ? 'border-tertiary bg-tertiary-container/20 text-tertiary'
      : selected ? 'border-primary/60 bg-primary-container/10 text-primary'
        : `border-outline-variant/30 ${revealed ? '' : 'hover:border-primary/50 hover:bg-surface-container-high'}`;
  const letter = bad ? 'bg-tertiary-container text-on-tertiary border-tertiary'
    : good || (selected && !revealed) ? 'bg-primary text-on-primary border-primary' : 'border-outline-variant/50 text-on-surface-variant';
  return (
    <button type="button" data-option={option.label} aria-pressed={selected} disabled={revealed} onClick={onClick} className={`w-full flex items-start gap-3 sm:gap-4 p-3 sm:p-4 rounded-xl border transition-all text-left disabled:cursor-default ${box}`}>
      <span className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold border ${letter}`}>{option.label}</span>
      <Rich text={option.text} className="text-sm pt-0.5 flex-1" />
      {(good || bad) && <Icon name={good ? 'check_circle' : 'cancel'} className="text-2xl mt-1" />}
    </button>
  );
}
