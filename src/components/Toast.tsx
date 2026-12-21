export function UndoToast(props: { message: string; onUndo: () => void }) {
  return (
    <div className="undo-toast" role="status">
      <span>{props.message.replace(' · Deshacer', '')}</span>
      <button type="button" onClick={props.onUndo}>Deshacer</button>
    </div>
  );
}
