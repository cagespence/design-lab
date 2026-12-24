// Below this width the board is laid out for a phone (the same number as in board.css).
export const PHONE = 700;
export const isPhone = () => typeof innerWidth === 'number' && innerWidth < PHONE;
