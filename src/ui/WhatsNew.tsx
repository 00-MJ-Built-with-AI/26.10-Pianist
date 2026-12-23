import { WHATS_NEW, type NewsEntry } from '../whatsNew';
import { Dialog } from './bits';
import type { ToolId } from './tools';

export function WhatsNew({ entries = WHATS_NEW, onClose, onTool }: { entries?: NewsEntry[]; onClose: () => void; onTool: (id: ToolId) => void }) {
  return (
    <Dialog title="What’s new" className="whats-new" onClose={onClose}>
      <div className="whats-list">
        {entries.map((e) => (
          <section key={e.n}>
            <div className="eyebrow">{new Date(`${e.date}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</div>
            <ul>
              {e.items.map((i) => (
                <li key={i.title}>
                  <span aria-hidden>{i.icon}</span>
                  <div>
                    <b>{i.title}</b>
                    <div className="muted small">{i.what}</div>
                  </div>
                  {i.tool && (
                    <button className="btn small" aria-label={`Try ${i.title}`} onClick={() => onTool(i.tool!)}>
                      Try it
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className="report-actions">
        <span className="spacer" />
        <button className="btn primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}
