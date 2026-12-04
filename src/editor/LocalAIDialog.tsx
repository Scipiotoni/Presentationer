// Consent before downloading the free on-device AI model, plus its download progress.
import { Cpu, Loader2 } from 'lucide-react';
import { useLocalAI, LOCAL_MODELS } from '../lib/localAI';
import { Modal, Seg } from '../ui/ui';

export function LocalAIDialog() {
  const asking = useLocalAI((s) => s.asking);
  const model = useLocalAI((s) => s.model);
  const status = useLocalAI((s) => s.status);
  const progress = useLocalAI((s) => s.progress);
  const text = useLocalAI((s) => s.text);
  const m = LOCAL_MODELS.find((x) => x.id === model) ?? LOCAL_MODELS[0];
  return (
    <>
      {asking && (
        <Modal title="Use free on-device AI?" icon={<Cpu size={18} />} onClose={() => asking(false)} footer={
          <>
            <button className="btn" onClick={() => asking(false)}>Not now</button>
            <button className="btn primary" onClick={() => asking(true)}>Download and start ({m.sizeGB} GB)</button>
          </>
        }>
          <p style={{ marginTop: 0, lineHeight: 1.5 }}>
            Free cloud AI isn't available for you right now, so Vela Studio can run an open-source AI model <b>on your own device</b> instead: free, private, no account or key.
          </p>
          <ul style={{ paddingLeft: 18, lineHeight: 1.55, marginTop: 0 }}>
            <li>It downloads once ({m.sizeGB} GB) and is then kept by your browser.</li>
            <li>It needs a recent Chrome or Edge on a computer with a graphics card (WebGPU).</li>
            <li>It's slower and simpler than Claude, especially for whole presentations.</li>
          </ul>
          <Seg block value={model} onChange={(v) => useLocalAI.getState().setPrefs({ model: v })} options={LOCAL_MODELS.map((x) => ({ value: x.id, label: `${x.label.split(' · ')[0]} (${x.sizeGB} GB)`, title: x.label }))} />
          <div className="small muted" style={{ marginTop: 6 }}>Standard gives better results; Light is smaller and faster.</div>
        </Modal>
      )}
      {status === 'loading' && (
        <div className="local-ai-progress">
          <Loader2 size={14} className="spin" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="small" style={{ fontWeight: 600 }}>Getting on-device AI ready… {Math.round(progress * 100)}%</div>
            <div className="ai-bar"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
            <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{text}</div>
          </div>
        </div>
      )}
    </>
  );
}
