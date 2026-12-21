import { EDITOR_FONT_DEFAULT, EDITOR_FONT_MAX, EDITOR_FONT_MIN, nudgeEditorFontSize } from '../lib/fontSize';

export function FontSizeControl(props: {
  value: number;
  onChange: (size: number) => void;
  compact?: boolean;
}) {
  const reset = props.value !== EDITOR_FONT_DEFAULT;
  return (
    <div className={`font-size-control ${props.compact ? 'compact' : ''}`}>
      {!props.compact && <span className="font-size-label">Tamaño de texto</span>}
      {props.compact && <span className="font-size-label">Tamaño</span>}
      <div className="font-size-row">
        <button
          type="button"
          className="font-size-nudge"
          aria-label="Reducir tamaño de texto"
          disabled={props.value <= EDITOR_FONT_MIN}
          onClick={() => props.onChange(nudgeEditorFontSize(props.value, -1))}
        >
          A-
        </button>
        {!props.compact && (
          <input
            className="font-size-slider"
            type="range"
            min={EDITOR_FONT_MIN}
            max={EDITOR_FONT_MAX}
            step={1}
            value={props.value}
            aria-label="Tamaño de texto"
            onChange={(event) => props.onChange(Number(event.target.value))}
          />
        )}
        <span className="font-size-readout">{props.value}px</span>
        <button
          type="button"
          className="font-size-nudge"
          aria-label="Aumentar tamaño de texto"
          disabled={props.value >= EDITOR_FONT_MAX}
          onClick={() => props.onChange(nudgeEditorFontSize(props.value, 1))}
        >
          A+
        </button>
      </div>
      {!props.compact && reset && (
        <button type="button" className="font-size-reset" onClick={() => props.onChange(EDITOR_FONT_DEFAULT)}>
          Restablecer
        </button>
      )}
    </div>
  );
}
