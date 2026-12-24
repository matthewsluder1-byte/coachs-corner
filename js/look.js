// How a team looks: its logo (three versions) and its color with readable text on it.

// These logos disappear on their own team's color, so ESPN's dark-background version is used there (design/logos.html).
const DARK_ON_COLOR = new Set(['LAR', 'NYG', 'NYJ']);
// ESPN's resizer: about 13 KB a logo instead of 38.
const img = path => `https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl/${path}.png&w=216&h=216`;
const file = abbr => encodeURIComponent(String(abbr).toLowerCase());

export const isDark = () => document.documentElement.dataset.theme === 'dark';
/** The logo for the page's own background. */
export const logo = (abbr, dark = isDark()) => img(`${dark ? '500-dark' : '500'}/${file(abbr)}`);
/** The logo for the team's own color. */
export const logoOnColor = abbr => img(`${DARK_ON_COLOR.has(abbr) ? '500-dark' : '500/scoreboard'}/${file(abbr)}`);

export function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Black or white, whichever reads better on this color. */
export const textOn = hex => { const l = luminance(hex); return 1.05 / (l + 0.05) >= (l + 0.05) / 0.05 ? '#ffffff' : '#111111'; };
/** CSS for a team's color (from the score feed; dark gray if the feed couldn't be reached). */
export const teamStyle = color => { const c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#3a3a3a'; return `--c:${c};--t:${textOn(c)}`; };
