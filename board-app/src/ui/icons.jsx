import { memo } from 'react';
// The board's icons are Microsoft's Fluent set, copied from @fluentui/svg-icons
// 1.1.348 (MIT: see icons/LICENSE), only the ones it uses, each drawn for the size it
// shows at. Icons carry the board's controls; their words live in the tooltip and the accessible name (D23).
import copy20Regular from './icons/copy_20_regular.svg?raw';
import copy20Filled from './icons/copy_20_filled.svg?raw';
import open16Regular from './icons/open_16_regular.svg?raw';
import grid16Regular from './icons/grid_16_regular.svg?raw';
import info16Regular from './icons/info_16_regular.svg?raw';
import tableSimple16Regular from './icons/table_simple_16_regular.svg?raw';
import arrowLeft20Regular from './icons/arrow_left_20_regular.svg?raw';
import chevronLeft20Regular from './icons/chevron_left_20_regular.svg?raw';
import chevronRight20Regular from './icons/chevron_right_20_regular.svg?raw';
import chevronDown12Regular from './icons/chevron_down_12_regular.svg?raw';
import cursor20Regular from './icons/cursor_20_regular.svg?raw';
import cursor20Filled from './icons/cursor_20_filled.svg?raw';
import comment20Regular from './icons/comment_20_regular.svg?raw';
import comment20Filled from './icons/comment_20_filled.svg?raw';
import mic20Regular from './icons/mic_20_regular.svg?raw';
import mic20Filled from './icons/mic_20_filled.svg?raw';
import note20Regular from './icons/note_20_regular.svg?raw';
import note20Filled from './icons/note_20_filled.svg?raw';
import bot20Regular from './icons/bot_20_regular.svg?raw';
import bot20Filled from './icons/bot_20_filled.svg?raw';
import options20Regular from './icons/options_20_regular.svg?raw';
import zoomIn20Regular from './icons/zoom_in_20_regular.svg?raw';
import zoomOut20Regular from './icons/zoom_out_20_regular.svg?raw';
import fullScreenMaximize20Regular from './icons/full_screen_maximize_20_regular.svg?raw';
import fullScreenMaximize20Filled from './icons/full_screen_maximize_20_filled.svg?raw';
import fullScreenMaximize16Regular from './icons/full_screen_maximize_16_regular.svg?raw';
import play16Filled from './icons/play_16_filled.svg?raw';
import grid20Regular from './icons/grid_20_regular.svg?raw';
import arrowCounterclockwise20Regular from './icons/arrow_counterclockwise_20_regular.svg?raw';
import open20Regular from './icons/open_20_regular.svg?raw';
import info20Regular from './icons/info_20_regular.svg?raw';
import layer20Regular from './icons/layer_20_regular.svg?raw';
import filter16Regular from './icons/filter_16_regular.svg?raw';
import rowTriple20Regular from './icons/row_triple_20_regular.svg?raw';
import star16Filled from './icons/star_16_filled.svg?raw';
import eye16Regular from './icons/eye_16_regular.svg?raw';
import location16Filled from './icons/location_16_filled.svg?raw';
import dismiss20Regular from './icons/dismiss_20_regular.svg?raw';
import dismiss16Regular from './icons/dismiss_16_regular.svg?raw';
import checkmark16Regular from './icons/checkmark_16_regular.svg?raw';
import arrowReply16Regular from './icons/arrow_reply_16_regular.svg?raw';
import arrowUp16Regular from './icons/arrow_up_16_regular.svg?raw';
import delete16Regular from './icons/delete_16_regular.svg?raw';
import sparkle16Regular from './icons/sparkle_16_regular.svg?raw';
import bot16Filled from './icons/bot_16_filled.svg?raw';
import note16Filled from './icons/note_16_filled.svg?raw';
import subtractCircle16Regular from './icons/subtract_circle_16_regular.svg?raw';
import subtractCircle16Filled from './icons/subtract_circle_16_filled.svg?raw';
import edit16Regular from './icons/edit_16_regular.svg?raw';
import edit16Filled from './icons/edit_16_filled.svg?raw';
import copy16Regular from './icons/copy_16_regular.svg?raw';
import copy16Filled from './icons/copy_16_filled.svg?raw';
import comment16Regular from './icons/comment_16_regular.svg?raw';
import comment16Filled from './icons/comment_16_filled.svg?raw';

// The board's name for it: its size, how it's drawn, and how it's drawn when it's on.
const ICONS = {
  across16: [16, tableSimple16Regular],
  info16: [16, info16Regular],
  frames16: [16, grid16Regular],
  external16: [16, open16Regular],
  variations: [20, copy20Regular, copy20Filled],
  back: [20, arrowLeft20Regular],
  left: [20, chevronLeft20Regular],
  right: [20, chevronRight20Regular],
  down: [12, chevronDown12Regular],
  use: [20, cursor20Regular, cursor20Filled],
  addcomment: [20, comment20Regular, comment20Filled],
  mic: [20, mic20Regular, mic20Filled],
  notes: [20, note20Regular, note20Filled],
  agent: [20, bot20Regular, bot20Filled],
  view: [20, options20Regular],
  zoomin: [20, zoomIn20Regular],
  zoomout: [20, zoomOut20Regular],
  fit: [20, fullScreenMaximize20Regular, fullScreenMaximize20Filled],
  wider: [16, fullScreenMaximize16Regular],
  play: [16, play16Filled],
  frames: [20, grid20Regular],
  restart: [20, arrowCounterclockwise20Regular],
  external: [20, open20Regular],
  info: [20, info20Regular],
  gates: [20, layer20Regular],
  filter: [16, filter16Regular],
  across: [20, rowTriple20Regular],
  star: [16, star16Filled],
  eye: [16, eye16Regular],
  pin: [16, location16Filled],
  close: [20, dismiss20Regular],
  close16: [16, dismiss16Regular],
  check: [16, checkmark16Regular],
  agree: [16, checkmark16Regular],
  reply: [16, arrowReply16Regular],
  send: [16, arrowUp16Regular],
  trash: [16, delete16Regular],
  sparkle: [16, sparkle16Regular],
  agent16: [16, bot16Filled],
  notes16: [16, note16Filled],
  'k-keep': [16, checkmark16Regular],
  'k-remove': [16, subtractCircle16Regular, subtractCircle16Filled],
  'k-rework': [16, edit16Regular, edit16Filled],
  'k-variations': [16, copy16Regular, copy16Filled],
  'k-note': [16, comment16Regular, comment16Filled],
};
const inside = (svg) => svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'));

// Drawn once, not each time its button is: a drawing swapped between press and release takes the click with it.
export const Icon = memo(function Icon({ name, className = '', on = false }) {
  const [size, off, lit = off] = ICONS[name];
  return <svg className={`ic ${className}`} viewBox={`0 0 ${size} ${size}`} width={size} height={size} fill="currentColor" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: inside(on ? lit : off) }} />;
});
