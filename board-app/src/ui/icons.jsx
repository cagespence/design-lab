// The board's icons are Microsoft's Fluent set (MIT), only the ones it uses, each drawn for the size it
// shows at. Icons carry the board's controls; their words live in the tooltip and the accessible name (D23).
import copy20Regular from '@fluentui/svg-icons/icons/copy_20_regular.svg?raw';
import copy20Filled from '@fluentui/svg-icons/icons/copy_20_filled.svg?raw';
import open16Regular from '@fluentui/svg-icons/icons/open_16_regular.svg?raw';
import grid16Regular from '@fluentui/svg-icons/icons/grid_16_regular.svg?raw';
import info16Regular from '@fluentui/svg-icons/icons/info_16_regular.svg?raw';
import tableSimple16Regular from '@fluentui/svg-icons/icons/table_simple_16_regular.svg?raw';
import arrowLeft20Regular from '@fluentui/svg-icons/icons/arrow_left_20_regular.svg?raw';
import chevronLeft20Regular from '@fluentui/svg-icons/icons/chevron_left_20_regular.svg?raw';
import chevronRight20Regular from '@fluentui/svg-icons/icons/chevron_right_20_regular.svg?raw';
import chevronDown12Regular from '@fluentui/svg-icons/icons/chevron_down_12_regular.svg?raw';
import cursor20Regular from '@fluentui/svg-icons/icons/cursor_20_regular.svg?raw';
import cursor20Filled from '@fluentui/svg-icons/icons/cursor_20_filled.svg?raw';
import comment20Regular from '@fluentui/svg-icons/icons/comment_20_regular.svg?raw';
import comment20Filled from '@fluentui/svg-icons/icons/comment_20_filled.svg?raw';
import mic20Regular from '@fluentui/svg-icons/icons/mic_20_regular.svg?raw';
import mic20Filled from '@fluentui/svg-icons/icons/mic_20_filled.svg?raw';
import note20Regular from '@fluentui/svg-icons/icons/note_20_regular.svg?raw';
import note20Filled from '@fluentui/svg-icons/icons/note_20_filled.svg?raw';
import bot20Regular from '@fluentui/svg-icons/icons/bot_20_regular.svg?raw';
import bot20Filled from '@fluentui/svg-icons/icons/bot_20_filled.svg?raw';
import options20Regular from '@fluentui/svg-icons/icons/options_20_regular.svg?raw';
import zoomIn20Regular from '@fluentui/svg-icons/icons/zoom_in_20_regular.svg?raw';
import zoomOut20Regular from '@fluentui/svg-icons/icons/zoom_out_20_regular.svg?raw';
import fullScreenMaximize20Regular from '@fluentui/svg-icons/icons/full_screen_maximize_20_regular.svg?raw';
import fullScreenMaximize20Filled from '@fluentui/svg-icons/icons/full_screen_maximize_20_filled.svg?raw';
import fullScreenMaximize16Regular from '@fluentui/svg-icons/icons/full_screen_maximize_16_regular.svg?raw';
import play16Filled from '@fluentui/svg-icons/icons/play_16_filled.svg?raw';
import grid20Regular from '@fluentui/svg-icons/icons/grid_20_regular.svg?raw';
import arrowCounterclockwise20Regular from '@fluentui/svg-icons/icons/arrow_counterclockwise_20_regular.svg?raw';
import open20Regular from '@fluentui/svg-icons/icons/open_20_regular.svg?raw';
import info20Regular from '@fluentui/svg-icons/icons/info_20_regular.svg?raw';
import layer20Regular from '@fluentui/svg-icons/icons/layer_20_regular.svg?raw';
import filter16Regular from '@fluentui/svg-icons/icons/filter_16_regular.svg?raw';
import rowTriple20Regular from '@fluentui/svg-icons/icons/row_triple_20_regular.svg?raw';
import star16Filled from '@fluentui/svg-icons/icons/star_16_filled.svg?raw';
import eye16Regular from '@fluentui/svg-icons/icons/eye_16_regular.svg?raw';
import location16Filled from '@fluentui/svg-icons/icons/location_16_filled.svg?raw';
import dismiss20Regular from '@fluentui/svg-icons/icons/dismiss_20_regular.svg?raw';
import dismiss16Regular from '@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw';
import checkmark16Regular from '@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw';
import arrowReply16Regular from '@fluentui/svg-icons/icons/arrow_reply_16_regular.svg?raw';
import arrowUp16Regular from '@fluentui/svg-icons/icons/arrow_up_16_regular.svg?raw';
import delete16Regular from '@fluentui/svg-icons/icons/delete_16_regular.svg?raw';
import sparkle16Regular from '@fluentui/svg-icons/icons/sparkle_16_regular.svg?raw';
import bot16Filled from '@fluentui/svg-icons/icons/bot_16_filled.svg?raw';
import note16Filled from '@fluentui/svg-icons/icons/note_16_filled.svg?raw';
import subtractCircle16Regular from '@fluentui/svg-icons/icons/subtract_circle_16_regular.svg?raw';
import subtractCircle16Filled from '@fluentui/svg-icons/icons/subtract_circle_16_filled.svg?raw';
import edit16Regular from '@fluentui/svg-icons/icons/edit_16_regular.svg?raw';
import edit16Filled from '@fluentui/svg-icons/icons/edit_16_filled.svg?raw';
import copy16Regular from '@fluentui/svg-icons/icons/copy_16_regular.svg?raw';
import copy16Filled from '@fluentui/svg-icons/icons/copy_16_filled.svg?raw';
import comment16Regular from '@fluentui/svg-icons/icons/comment_16_regular.svg?raw';
import comment16Filled from '@fluentui/svg-icons/icons/comment_16_filled.svg?raw';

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
  'k-remove': [16, subtractCircle16Regular, subtractCircle16Filled],
  'k-rework': [16, edit16Regular, edit16Filled],
  'k-variations': [16, copy16Regular, copy16Filled],
  'k-note': [16, comment16Regular, comment16Filled],
};
const inside = (svg) => svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'));

export function Icon({ name, className = '', on = false }) {
  const [size, off, lit = off] = ICONS[name];
  return <svg className={`ic ${className}`} viewBox={`0 0 ${size} ${size}`} width={size} height={size} fill="currentColor" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: inside(on ? lit : off) }} />;
}
