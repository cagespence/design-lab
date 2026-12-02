import { Button } from '@ui-sdk/react/button';

// Problems are said at once, in the error colour, and say what happens next (A6, spec 6.3, m18).
export function Banners({ state, store }) {
  const out = [];
  if (state.loadError) {
    out.push(
      <div key="load" className="banner" data-tone="error" role="alert" data-testid="load-error">
        <span>Your saved notes didn't load ({state.loadError}). Trying again; Submit waits until they load.</span>
        <Button onClick={() => store.retry()}>Try now</Button>
      </div>,
    );
  } else if (!state.readOnly && (state.save === 'error' || (state.loaded && !state.live && state.everLive))) {
    const sending = state.doc.submitted && !state.serverSubmitted;
    out.push(
      <div key="save" className="banner" data-tone="error" role="alert" data-testid="save-error">
        <span>
          {sending ? 'Not sent: ' : 'Not saved: '}
          {state.saveError ?? "the board's server stopped"}. Nothing you typed is lost; it {sending ? 'sends' : 'saves'} by itself when the server is back.
        </span>
        <Button onClick={() => store.retry()}>Try now</Button>
      </div>,
    );
  }
  return out.length ? <div className="banners">{out}</div> : null;
}
