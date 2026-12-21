import { useEffect, useRef, useState } from 'react';
import {
  applySpellReplacement,
  checkSpanishNote,
  reindexSpellIssues,
  resolveSpellIssue,
  SPELLCHECK_ERROR,
  type SpellIssue,
} from '../lib/spellcheck';
import { IconClose, IconSpellcheck } from './Icons';

export function SpellcheckControl(props: {
  body: string;
  onBody: (body: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState(false);
  const [foundCount, setFoundCount] = useState(0);
  const [issues, setIssues] = useState<SpellIssue[]>([]);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef(props.body);
  bodyRef.current = props.body;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const runCheck = async () => {
    setOpen(true);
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

  return (
    <div className="spellcheck" ref={wrapRef}>
      <button
        type="button"
        className={`text-btn spellcheck-btn ${open ? 'active' : ''}`}
        onClick={() => {
          if (open && !busy) {
            setOpen(false);
            return;
          }
          void runCheck();
        }}
        title="Revisar ortografía y gramática"
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <IconSpellcheck size={16} />
        <span>Ortografía</span>
      </button>
      {open && (
        <div className="spellcheck-panel" role="dialog" aria-label="Ortografía y gramática">
          <div className="spellcheck-head">
            <strong>Ortografía</strong>
            <button type="button" className="icon-btn quiet" aria-label="Cerrar corrector" onClick={() => setOpen(false)}>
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
      )}
    </div>
  );
}
