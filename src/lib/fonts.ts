import type { Design, DesignElement, CustomFont } from './types';

export interface FontInfo {
  family: string;
  category: 'sans' | 'serif' | 'display' | 'handwriting' | 'mono';
}

// Curated list of popular, free Google Fonts (all open licensed: OFL / Apache).
const LIST: Record<FontInfo['category'], string[]> = {
  sans: [
    'Inter', 'Poppins', 'Montserrat', 'Roboto', 'Open Sans', 'Lato', 'Nunito', 'Raleway', 'Work Sans', 'DM Sans',
    'Manrope', 'Plus Jakarta Sans', 'Outfit', 'Urbanist', 'Sora', 'Lexend', 'Figtree', 'Rubik', 'Karla', 'Mulish',
    'Quicksand', 'Barlow', 'Barlow Condensed', 'Oswald', 'Archivo', 'Archivo Black', 'Heebo', 'Hind', 'Fira Sans',
    'IBM Plex Sans', 'Source Sans 3', 'Noto Sans', 'PT Sans', 'Ubuntu', 'Cabin', 'Josefin Sans', 'Exo 2', 'Titillium Web',
    'Kanit', 'Prompt', 'Red Hat Display', 'Space Grotesk', 'Epilogue', 'Be Vietnam Pro', 'Public Sans', 'Albert Sans',
    'Onest', 'Instrument Sans', 'Schibsted Grotesk', 'Bricolage Grotesque', 'League Spartan', 'Anton', 'Bebas Neue',
    'Fjalla One', 'Teko', 'Saira', 'Chivo', 'Assistant', 'Varela Round', 'M PLUS Rounded 1c', 'Nunito Sans',
  ],
  serif: [
    'Playfair Display', 'Merriweather', 'Lora', 'Libre Baskerville', 'EB Garamond', 'Cormorant Garamond', 'Crimson Text',
    'PT Serif', 'Noto Serif', 'Source Serif 4', 'DM Serif Display', 'DM Serif Text', 'Bitter', 'Roboto Slab',
    'Zilla Slab', 'Arvo', 'Abril Fatface', 'Prata', 'Cinzel', 'Spectral', 'Fraunces', 'Young Serif', 'Instrument Serif',
    'Gloock', 'Bodoni Moda', 'Libre Caslon Text', 'Cardo', 'Old Standard TT', 'Rozha One', 'Yeseva One', 'Marcellus',
  ],
  display: [
    'Lobster', 'Righteous', 'Bungee', 'Bungee Shade', 'Monoton', 'Fredoka', 'Comfortaa', 'Alfa Slab One', 'Russo One',
    'Passion One', 'Black Ops One', 'Bangers', 'Luckiest Guy', 'Titan One', 'Press Start 2P', 'Audiowide', 'Orbitron',
    'Syncopate', 'Unbounded', 'Rubik Mono One', 'Ultra', 'Chango', 'Shrikhand', 'Bowlby One', 'Staatliches',
    'Rammetto One', 'Bagel Fat One', 'Dela Gothic One', 'Climate Crisis', 'Rubik Glitch', 'Nabla', 'Silkscreen',
    'Fascinate', 'Faster One', 'Codystar', 'Poiret One', 'Megrim', 'Major Mono Display', 'Train One', 'Rubik Bubbles',
  ],
  handwriting: [
    'Dancing Script', 'Pacifico', 'Caveat', 'Great Vibes', 'Satisfy', 'Sacramento', 'Kalam', 'Shadows Into Light',
    'Indie Flower', 'Amatic SC', 'Permanent Marker', 'Patrick Hand', 'Homemade Apple', 'Allura', 'Parisienne',
    'Alex Brush', 'Yellowtail', 'Kaushan Script', 'Courgette', 'Cookie', 'Marck Script', 'Gochi Hand', 'Rock Salt',
    'Covered By Your Grace', 'Gloria Hallelujah', 'Nothing You Could Do', 'Reenie Beanie', 'Mrs Saint Delafield',
    'Pinyon Script', 'Tangerine', 'Mr Dafoe', 'Herr Von Muellerhoff', 'Birthstone', 'Whisper', 'Ballet',
  ],
  mono: [
    'JetBrains Mono', 'Fira Code', 'Roboto Mono', 'Space Mono', 'IBM Plex Mono', 'Source Code Pro', 'Inconsolata',
    'DM Mono', 'Courier Prime', 'Ubuntu Mono', 'Azeret Mono', 'Martian Mono', 'Victor Mono', 'Red Hat Mono',
  ],
};

export const FONTS: FontInfo[] = (Object.keys(LIST) as FontInfo['category'][]).flatMap((category) =>
  LIST[category].map((family) => ({ family, category })),
);

export const FONT_CATEGORIES: { id: FontInfo['category'] | 'all' | 'brand' | 'custom'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'sans', label: 'Sans serif' },
  { id: 'serif', label: 'Serif' },
  { id: 'display', label: 'Display' },
  { id: 'handwriting', label: 'Script' },
  { id: 'mono', label: 'Mono' },
];

export const SYSTEM_FONTS = ['Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'system-ui'];

const loaded = new Set<string>(['Inter']);
const customLoaded = new Map<string, string>();

export function fontStack(family: string) {
  const cat = FONTS.find((f) => f.family === family)?.category;
  const fallback = cat === 'serif' ? 'Georgia, serif' : cat === 'mono' ? 'monospace' : cat === 'handwriting' ? 'cursive' : 'Inter, system-ui, sans-serif';
  return `"${family}", ${fallback}`;
}

/** Injects the Google Fonts stylesheet for a family (all weights, both styles). */
export function loadGoogleFont(family: string) {
  if (!family || loaded.has(family) || SYSTEM_FONTS.includes(family) || customLoaded.has(family)) return;
  loaded.add(family);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.crossOrigin = 'anonymous';
  const weights = '100,200,300,400,500,600,700,800,900,100i,200i,300i,400i,500i,600i,700i,800i,900i';
  // The v1 CSS API tolerates weights a family does not have.
  link.href = `https://fonts.googleapis.com/css?family=${encodeURIComponent(family).replace(/%20/g, '+')}:${weights}&display=swap`;
  link.dataset.font = family;
  document.head.appendChild(link);
}

export function loadCustomFont(f: CustomFont) {
  if (customLoaded.get(f.family) === f.url) return;
  customLoaded.set(f.family, f.url);
  const style = document.createElement('style');
  style.dataset.customFont = f.family;
  style.textContent = `@font-face { font-family: "${f.family.replace(/"/g, '')}"; src: url("${f.url}"); font-display: swap; }`;
  document.head.appendChild(style);
}

function collect(el: DesignElement, out: Set<string>) {
  if (el.type === 'text') {
    out.add(el.style.fontFamily);
    for (const m of el.html.matchAll(/font-family:\s*&quot;([^&]+)&quot;|font-family:\s*"([^"]+)"|face="([^"]+)"/g)) out.add(m[1] || m[2] || m[3]);
  } else if (el.type === 'shape' && el.text) out.add(el.text.style.fontFamily);
  else if (el.type === 'chart') out.add(el.options.fontFamily);
  else if (el.type === 'table') out.add(el.style.fontFamily);
  else if (el.type === 'group') el.children.forEach((c) => collect(c, out));
}

export function designFonts(design: Design) {
  const out = new Set<string>();
  for (const p of design.pages) for (const el of p.elements) collect(el, out);
  return [...out].filter(Boolean);
}

export function ensureDesignFonts(design: Design) {
  design.fonts?.forEach(loadCustomFont);
  designFonts(design).forEach(loadGoogleFont);
}

/** Resolves once all fonts used in the design have loaded (or after a timeout). */
export async function waitForFonts(design: Design, timeout = 6000) {
  ensureDesignFonts(design);
  const fams = designFonts(design);
  const loads = fams.flatMap((f) => [`400 16px "${f}"`, `700 16px "${f}"`].map((spec) => document.fonts.load(spec).catch(() => null)));
  await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, timeout))]);
  await document.fonts.ready;
}
