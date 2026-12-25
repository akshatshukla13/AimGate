/** How much is done: right answers in green, the rest of what was done in grey. The numbers always stand beside it. */
export default function Covered({ total, done, right, className = 'h-2' }) {
  const width = (n) => ({ width: `${total ? (n / total) * 100 : 0}%`, minWidth: n ? 3 : 0 });
  return (
    <span aria-hidden="true" className={`flex gap-[2px] rounded-full bg-surface-container-highest overflow-hidden ${className}`}>
      {right > 0 && <span className="block h-full rounded-full bg-primary-container" style={width(right)} />}
      {done > right && <span className="block h-full rounded-full bg-[#6b776a]" style={width(done - right)} />}
    </span>
  );
}
