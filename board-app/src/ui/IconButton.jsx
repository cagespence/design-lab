import { Button } from '@ui-sdk/react/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { Icon } from './icons.jsx';

// An icon with its words in the tooltip and the accessible name (D23, parked level 6).
export function IconButton({ icon, label, tip, children, className = 'ib', ...rest }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button className={className} aria-label={label} {...rest} />}>
        <Icon name={icon} on={!!rest['aria-pressed']} />{children}
      </TooltipTrigger>
      <TooltipContent>{tip ?? label}</TooltipContent>
    </Tooltip>
  );
}
