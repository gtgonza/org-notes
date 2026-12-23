import { useState } from 'react';
import { formatCloudStatus, type FirebaseSyncState } from '../lib/firebaseSync';
import { firebaseConfigSource, parseFirebaseConfig, resolveFirebaseConfig, serializeFirebaseConfig } from '../lib/firebaseConfig';
import { FontSizeControl } from './FontSizeControl';

export function SettingsModal(props: {
  cloudState: FirebaseSyncState | null;
  editorFontSize: number;
  onEditorFontSize: (size: number) => void;
  dictionary: string[];
  onAddDictionaryWord: (word: string) => void;
  onRemoveDictionaryWord: (word: string) => void;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveConfig: (configText: string) => Promise<void>;
  onClearConfig: () => Promise<void>;
  onRecovery: () => void;
  onExportAll: () => void;
}) {
  const configured = Boolean(resolveFirebaseConfig());
  const source = firebaseConfigSource();
  const [configOpen, setConfigOpen] = useState(!configured);
  const [configText, setConfigText] = useState(() => {
    const current = resolveFirebaseConfig();
    return current ? serializeFirebaseConfig(current) : '';
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const signedIn = Boolean(props.cloudState?.signedIn);
  const status = props.cloudState ? formatCloudStatus(props.cloudState, 'settings') : 'Conectar nube';
  const [dictionaryDraft, setDictionaryDraft] = useState('');

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Sincronización en la nube (Firebase)</h3>
        <p className="settings-help">
          Las notas siguen viviendo primero en este navegador. Con Google y Firebase se sincronizan
          al instante entre Windows, Mac y iPhone, también sin conexión. Si la misma nota cambia
          en dos sitios, gana la edición más reciente.
        </p>

        {!configured && (
          <p className="hint">Pega tu <code>firebaseConfig</code> en Configuración de Firebase para conectar la nube.</p>
        )}

        {configured && !signedIn && (
          <div className="cloud-panel">
            <p className="settings-help">Inicia sesión con Google para sincronizar notas, secciones y Destacadas en todos tus dispositivos.</p>
            <button className="primary google-signin" disabled={busy} onClick={() => void run(props.onSignIn)}>
              Iniciar sesión con Google
            </button>
          </div>
        )}

        {configured && signedIn && (
          <div className="cloud-panel">
            <p className="cloud-account">
              <strong>{props.cloudState?.user?.displayName || 'Cuenta de Google'}</strong>
              {props.cloudState?.user?.email ? <span>{props.cloudState.user.email}</span> : null}
            </p>
            <p className={`cloud-status ${props.cloudState?.status ?? ''}`}>{status}</p>
            <button className="text-btn" disabled={busy} onClick={() => void run(props.onSignOut)}>
              Cerrar sesión
            </button>
          </div>
        )}

        {error ? <p className="hint cloud-error">{error}</p> : null}

        <section className="font-size-settings">
          <FontSizeControl value={props.editorFontSize} onChange={props.onEditorFontSize} />
          <p className="settings-help">El tamaño se guarda en este dispositivo, así el escritorio y el iPhone pueden usar medidas distintas.</p>
        </section>

        <section className="dictionary-settings">
          <h3>Diccionario personal</h3>
          <p className="settings-help">
            Las palabras y siglas de esta lista no se marcan en Ortografía. Se guardan en este
            dispositivo y se sincronizan con tu cuenta.
          </p>
          {props.dictionary.length > 0 ? (
            <ul className="dictionary-pills">
              {props.dictionary.map((word) => (
                <li key={word} className="dictionary-pill">
                  <span>{word}</span>
                  <button
                    type="button"
                    className="dictionary-pill-remove"
                    aria-label={`Quitar ${word} del diccionario`}
                    onClick={() => props.onRemoveDictionaryWord(word)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">Todavía no hay palabras guardadas.</p>
          )}
          <form
            className="dictionary-add"
            onSubmit={(event) => {
              event.preventDefault();
              const word = dictionaryDraft.trim();
              if (!word) return;
              props.onAddDictionaryWord(word);
              setDictionaryDraft('');
            }}
          >
            <input
              className="field"
              value={dictionaryDraft}
              onChange={(event) => setDictionaryDraft(event.target.value)}
              placeholder="Agregar una palabra o sigla"
              aria-label="Agregar una palabra o sigla"
              maxLength={40}
            />
            <button className="text-btn" type="submit" disabled={!dictionaryDraft.trim()}>
              Agregar
            </button>
          </form>
        </section>

        <button
          className="config-toggle"
          type="button"
          aria-expanded={configOpen}
          onClick={() => setConfigOpen((open) => !open)}
        >
          Configuración de Firebase
        </button>
        {configOpen && (
          <div className="settings-form">
            {configured ? (
              <p className="hint">
                {source === 'saved'
                  ? 'Hay una configuración guardada en este dispositivo.'
                  : 'Firebase ya está configurado en la app.'}
              </p>
            ) : (
              <p className="hint">Pega el JSON o el fragmento <code>const firebaseConfig = {'{ ... }'}</code> de Firebase Console.</p>
            )}
            <textarea
              className="field config-input"
              value={configText}
              onChange={(e) => setConfigText(e.target.value)}
              placeholder={'{\n  "apiKey": "...",\n  "authDomain": "...",\n  "projectId": "...",\n  "appId": "..."\n}'}
              spellCheck={false}
            />
            <div className="config-actions">
              <button
                className="text-btn"
                disabled={busy || !configText.trim()}
                onClick={() => void run(async () => {
                  await props.onSaveConfig(configText);
                  setConfigText(serializeFirebaseConfig(parseFirebaseConfig(configText)!));
                })}
              >
                Guardar configuración
              </button>
              <button
                className="text-btn"
                disabled={busy || source !== 'saved'}
                onClick={() => void run(async () => {
                  await props.onClearConfig();
                  const next = resolveFirebaseConfig();
                  setConfigText(next ? serializeFirebaseConfig(next) : '');
                })}
              >
                Borrar configuración
              </button>
            </div>
          </div>
        )}

        <div className="modal-actions">
          <button className="text-btn" onClick={props.onRecovery}>Papelera y respaldos</button>
          <button className="text-btn" onClick={props.onExportAll}>Exportar .zip</button>
          <button className="text-btn" onClick={props.onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}
