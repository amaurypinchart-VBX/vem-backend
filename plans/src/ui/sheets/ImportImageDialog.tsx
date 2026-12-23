// « 🖼 Importer une image » : fichier, collage (bouton pour téléphone / tablette, Ctrl+V sinon) ; les raccourcis et le
// glisser-déposer marchent aussi sans ouvrir cette fenêtre (voir SheetEditor).
import { useEffect, useRef, useState } from 'react';
import { readClipboardImage } from './importImage';

export function ImportImageDialog({ replace, busy, onFiles, onClose }: { replace: boolean; busy: boolean; onFiles: (files: File[]) => void; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    // les raccourcis de l'éditeur (Suppr, flèches…) ne touchent pas la planche derrière ; Ctrl+V reste actif
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const paste = async () => {
    try {
      const f = await readClipboardImage();
      if (f) onFiles([f]);
      else setMessage('Aucune image copiée : fais d’abord ta capture d’écran (ou copie une image), puis reviens ici.');
    } catch {
      setMessage('Le navigateur refuse l’accès au presse-papiers avec ce bouton : utilise Ctrl+V (Cmd+V sur Mac) ou choisis un fichier.');
    }
  };
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Importer une image" data-testid="import-image" style={{ width: 'min(520px, 100%)' }}>
        <div className="card-head">
          <h2>{replace ? 'Remplacer l’image' : 'Ajouter une image à la planche'}</h2>
          <div className="spacer" />
          <button className="btn small ghost" onClick={onClose} title="Fermer (Échap)">
            ✕
          </button>
        </div>
        <div className="modal-body" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <button className="btn primary" disabled={busy} onClick={() => input.current?.click()} style={{ justifyContent: 'center' }}>
            📁 Choisir {replace ? 'un fichier' : 'un ou plusieurs fichiers'}
          </button>
          <button className="btn" disabled={busy} onClick={() => void paste()} data-testid="import-image-paste" style={{ justifyContent: 'center' }}>
            📋 Coller l’image copiée
          </button>
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple={!replace}
            hidden
            data-testid="import-image-file"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) onFiles(files);
            }}
          />
          {message && <div className="stale-box">{message}</div>}
          <div className="hint">
            {busy
              ? 'Envoi de l’image…'
              : 'Plus rapide, directement sur la planche : capture d’écran (Windows + Maj + S), puis Ctrl+V. Ou glisse un fichier image sur la planche.'}
          </div>
        </div>
      </div>
    </div>
  );
}
