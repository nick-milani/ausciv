// Core Zero is the villain: every time the game prints its name, it is marked up so it reads as the bad guy (a red,
// glowing, slightly glitching name; style.css .villain). Pass HTML that is already escaped.
export const villain = (html) => String(html).replace(/Core Zero/g, '<b class="villain">Core Zero</b>');
