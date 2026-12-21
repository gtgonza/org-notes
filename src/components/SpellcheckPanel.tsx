import { useEffect, useRef, useState } from 'react';
import {
  applySpellReplacement,
  checkSpanishNote,
  reindexSpellIssues,
  resolveSpellIssue,
  SPELLCHECK_ERROR,
  type SpellIssue,
} from '../lib/spellcheck';
import { IconClose } from './Icons';

export function SpellcheckPanel(props: {
  body: string;
  onBody: (body: string) => void;
  open: boolean;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState(false);
  const [foundCount, setFoundCount] = useState(0);
  const [issues, setIssues] = useState<SpellIssue[]>([]);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef(props.body);
  bodyRef.current = props.body;

  useEffect(() => {
    if (!props.open) return;
    const onPointer = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) props.onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') props.onClose();
    };
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [props.open, props.onClose]);

  useEffect(() => {
    if (!props.open) return;
    void runCheck();
    // Recheck only when the user opens the panel from the note menu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  const runCheck = async () => {
    setBusy(true);
    setError('');
    setChecked(false);
    try {
      const next = await checkSpanishNote(bodyRef.current);
      setIssues(next);
      setFoundCount(next.length);
      setChecked(true);
    } catch {
      setIssues([]);
      setError(SPELLCHECK_ERROR);
    } finally {
      setBusy(false);
    }
  };

  const applyFix = (issue: SpellIssue, replacement: string) => {
    const resolved = resolveSpellIssue(props.body, issue);
    if (!resolved) {
      setIssues((current) => current.filter((item) => item.id !== issue.id));
      return;
    }
    const nextBody = applySpellReplacement(props.body, resolved.offset, resolved.length, replacement);
    props.onBody(nextBody);
    setIssues((current) => reindexSpellIssues(current, issue.id, resolved.offset, resolved.length, replacement));
  };

  const ignoreIssue = (id: string) => {
    setIssues((current) => current.filter((item) => item.id !== id));
  };

  const visibleIssues = issues;
  const clean = checked && !busy && !error && foundCount === 0;
  const cleared = checked && !busy && !error && foundCount > 0 && visibleIssues.length === 0;

  if (!props.open) return null;

  return (
    <div className="spellcheck-panel" role="dialog" aria-label="Ortografía y gramática" ref={wrapRef}>
      <div className="spellcheck-head">
        <strong>Ortografía</strong>
        <button type="button" className="icon-btn quiet" aria-label="Cerrar corrector" onClick={props.onClose}>
          <IconClose size={16} />
        </button>
      </div>
      {busy && <p className="spellcheck-status">Revisando el texto…</p>}
      {error && <p className="spellcheck-status error">{error}</p>}
      {clean && <p className="spellcheck-status ok">Sin errores de ortografía ni gramática</p>}
      {cleared && <p className="spellcheck-status ok">No quedan avisos en esta revisión</p>}
      {!busy && !error && visibleIssues.length > 0 && (
        <>
          <p className="spellcheck-status">
            {visibleIssues.length === 1 ? '1 posible error' : `${visibleIssues.length} posibles errores`}
          </p>
          <ul className="spellcheck-list">
            {visibleIssues.map((issue) => (
              <li key={issue.id} className="spellcheck-item">
                <p className="spellcheck-snippet">{issue.snippet}</p>
                <p className="spellcheck-message">{issue.message}</p>
                <div className="spellcheck-actions">
                  {issue.replacements.map((replacement) => (
                    <button
                      key={`${issue.id}-${replacement}`}
                      type="button"
                      className="spellcheck-pill"
                      onClick={() => applyFix(issue, replacement)}
                    >
                      {replacement}
                    </button>
                  ))}
                  <button type="button" className="spellcheck-ignore" onClick={() => ignoreIssue(issue.id)}>
                    Ignorar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
