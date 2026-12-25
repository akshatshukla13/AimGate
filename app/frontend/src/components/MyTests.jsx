import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { savePlan, useProgress } from '../progress.js';
import TestEditor, { testLine } from './TestEditor.jsx';
import { Button, buttonClass, Card, Icon, Modal } from './ui.jsx';

function Edit({ plan, onClose }) {
  const [test, setTest] = useState(plan);
  return (
    <Modal title="Edit test" sheet onClose={onClose}>
      <TestEditor value={test} onChange={(v) => setTest({ ...test, ...v })} />
      <div className="flex justify-end gap-2 mt-4"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!test.name.trim() || !test.minutes} onClick={() => { savePlan(plan.id, { ...test, name: test.name.trim() }); onClose(); }}>Save</Button></div>
    </Modal>
  );
}

/** Tests the student published from the tutor. */
export default function MyTests({ onStart }) {
  const { plans, tests } = useProgress();
  const [dialog, setDialog] = useState(null);
  const close = useCallback(() => setDialog(null), []);
  const icon = 'w-10 h-10 shrink-0 rounded-lg inline-flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high';
  return (
    <section data-my-tests>
      <div className="flex items-center gap-2 mb-3">
        <h2 className="font-semibold font-headline flex-1">My tests</h2>
        <Link to="/chat" state={plans.length ? undefined : { ask: 'Make me a test on ' }} className={buttonClass('secondary', 'sm', 'min-h-10')}><Icon name="chat" />Make one with the tutor</Link>
      </div>
      {!plans.length && <p className="text-sm text-on-surface-variant">Tell the tutor what you find hard. The tests you publish there appear here.</p>}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {plans.map((p) => {
          const taken = tests.filter((t) => t.plan === p.id && t.max);
          const top = [...taken].sort((a, b) => b.score / b.max - a.score / a.max)[0];
          return (
            <Card key={p.id} className="p-4">
              <div className="flex items-start gap-1">
                <div className="flex-1 min-w-0"><p className="font-medium text-sm break-words">{p.name}</p><p className="text-xs text-on-surface-variant mt-0.5">{testLine(p)}</p>{top && <p className="text-xs text-primary mt-0.5">Taken {taken.length === 1 ? 'once' : `${taken.length} times`}, best {top.score} / {top.max}</p>}</div>
                <button type="button" aria-label={`Edit ${p.name}`} title="Rename or edit" onClick={() => setDialog({ edit: p })} className={icon}><Icon name="edit" className="text-lg" /></button>
                <button type="button" aria-label={`Delete ${p.name}`} title="Delete" onClick={() => setDialog({ remove: p })} className={icon}><Icon name="delete" className="text-lg" /></button>
              </div>
              <Button size="sm" className="min-h-10 mt-3" aria-label={`Start ${p.name}`} onClick={() => onStart(p)}><Icon name="play_arrow" />Start</Button>
            </Card>
          );
        })}
      </div>
      {dialog?.edit && <Edit plan={dialog.edit} onClose={close} />}
      {dialog?.remove && <Modal title="Delete this test?" onClose={close}><p className="text-sm text-on-surface-variant mb-4">“{dialog.remove.name}” leaves your tests. Results you already have stay.</p><div className="flex justify-end gap-2"><Button variant="ghost" onClick={close}>Cancel</Button><Button onClick={() => { savePlan(dialog.remove.id, null); close(); }}>Delete</Button></div></Modal>}
    </section>
  );
}
