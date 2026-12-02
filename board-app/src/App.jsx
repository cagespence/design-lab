import { useEffect, useMemo, useState } from 'react';
import * as api from './data/api.js';
import { useFeedbackStore } from './data/useStore.js';
import { stageWords, tabTitle, when } from './data/words.js';
import { Bar } from './ui/Bar.jsx';
import { Banners } from './ui/Banners.jsx';
import { DataView } from './ui/DataView.jsx';

// Which gate to show: ?gate=<id> for an earlier gate (read-only), otherwise the live one.
const askedGate = () => new URLSearchParams(location.search).get('gate');

export function App() {
  const [list, setList] = useState(null);
  const [listError, setListError] = useState(null);
  const [gate, setGate] = useState(null);
  const [gateError, setGateError] = useState(null);

  useEffect(() => {
    let stop = false, t;
    const load = () => api.listGates().then((l) => { if (!stop) { setList(l); setListError(null); } }, (e) => { if (!stop) { setListError(e.message); t = setTimeout(load, 2000); } });
    load();
    return () => { stop = true; clearTimeout(t); };
  }, []);

  const gateId = list ? (askedGate() ?? list.live) : null;
  const meta = list?.gates.find((g) => g.id === gateId) ?? null;
  const readOnly = !!list && gateId !== list.live;

  useEffect(() => {
    if (!gateId) return;
    setGate(null); setGateError(null);
    api.getGate(gateId).then(setGate, (e) => setGateError(e.message));
  }, [gateId]);

  useEffect(() => { document.title = gate ? tabTitle(gate) : 'Gate board'; }, [gate]);

  const [store, state] = useFeedbackStore(gate ? gateId : null, readOnly);

  if (listError && !list) return <Empty title="Can't reach the board's server" body={`${listError}. Start it again with node tools/board.mjs; this page reconnects by itself.`} error />;
  if (!list) return <Empty title="Loading…" />;
  if (!gateId) return <NoGate list={list} />;
  if (gateError) return <Empty title={`Gate ${gateId} can't be opened`} body={gateError} error />;
  if (!gate || !state) return <Empty title="Loading…" />;

  return (
    <div className="board">
      <Bar gate={gate} meta={meta} state={state} store={store} list={list} readOnly={readOnly} />
      <Banners state={state} store={store} />
      <DataView gate={gate} state={state} store={store} />
    </div>
  );
}

function Empty({ title, body, error }) {
  return (
    <main className="empty" data-error={error ? '' : undefined}>
      <h1>{title}</h1>
      {body && <p>{body}</p>}
    </main>
  );
}

// No gate live (spec 1.4, B3): nothing waits on the owner; link to the last gate.
function NoGate({ list }) {
  const last = useMemo(() => [...list.gates].sort((a, b) => String(b.published_at ?? '').localeCompare(String(a.published_at ?? '')))[0], [list]);
  useEffect(() => { document.title = `${last?.lab_name ?? 'Lab'} · Nothing waiting`; }, [last]);
  return (
    <main className="empty" data-state="nogate">
      <h1>Nothing is waiting on you</h1>
      <p>No gate is open. The lab is building the next one; this page shows it when it's ready.</p>
      {last && <p><a href={`?gate=${last.id}`}>Last gate: {stageWords(last.stage).noun}{last.submitted_at ? `, submitted ${when(last.submitted_at)}` : ''}</a></p>}
    </main>
  );
}
