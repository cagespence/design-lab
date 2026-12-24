import { Button } from '@ui-sdk/react/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { Icon } from './icons.jsx';

// A tooltip is a name and its keys, on one line: a few words, never how something works.
export const Tip = ({ children, keys }) => <TooltipContent sideOffset={10}>{children}{[keys ?? []].flat().map((k) => <kbd key={k}>{k}</kbd>)}</TooltipContent>;

// An icon with its words in the tooltip and the accessible name (D23, parked level 6).
export function IconButton({ icon, label, tip, keys, children, className = 'ib', ...rest }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button className={className} aria-label={label} {...rest} />}>
        <Icon name={icon} on={!!rest['aria-pressed']} />{children}
      </TooltipTrigger>
      <Tip keys={keys}>{tip ?? label}</Tip>
    </Tooltip>
  );
}
