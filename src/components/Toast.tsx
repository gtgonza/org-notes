export function UndoToast(props: { message: string; onUndo: () => void }) {
  return (
    <div className="undo-toast" role="status">
      <span>{props.message.replace(' · Deshacer', '')}</span>
      <button type="button" onClick={props.onUndo}>Deshacer</button>
    </div>
  );
}

export function CaptureToast(props: { message: string; onOpen?: () => void }) {
  return (
    <div className="undo-toast capture-toast" role="status">
      <span>{props.message}</span>
      {props.onOpen ? (
        <button type="button" onClick={props.onOpen}>Abrir</button>
      ) : null}
    </div>
  );
}
