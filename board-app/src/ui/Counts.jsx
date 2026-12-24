import { Icon } from './icons.jsx';

// How many notes are on a picture: the agents', then yours. The same mark wherever a screen is shown small.
export function Counts({ mine = 0, agents = 0 }) {
  if (!mine && !agents) return null;
  return (
    <span className="cv-c">
      {agents > 0 && <span className="ag-n" title={`${agents} from the agents`}><Icon name="agent16" />{agents}</span>}
      {mine > 0 && <span className="cnt" title={`${mine} of your notes`}><Icon name="notes16" />{mine}</span>}
    </span>
  );
}
