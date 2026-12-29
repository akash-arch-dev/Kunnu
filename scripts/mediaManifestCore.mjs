import fs from 'node:fs';
import path from 'node:path';

export const TV_SUPPORTED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
export const DJ_SUPPORTED_EXTENSIONS = ['.mp3', '.ogg', '.wav', '.m4a'];
export const MEME_SUPPORTED_EXTENSIONS = ['.mp3', '.wav', '.ogg'];
export const BAND_SUPPORTED_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.m4a'];

export const BIRTHDAY_BAND_INSTRUMENTS = [
  'guitar',
  'piano',
  'drums',
  'trumpet',
  'saxophone',
  'violin',
  'accordion',
  'tambourine',
];

/**
 * Convert a media filename like "summer-party.mp3" or "beach_trip_02.jpg"
 * into a clean display title ("Summer Party" / "Beach Trip 02").
 */
export function formatDisplayTitle(filename) {
  const ext = path.extname(filename);
  const base = ext ? filename.slice(0, -ext.length) : filename;
  const cleaned = base
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return 'Untitled';
  }

  return cleaned
    .split(' ')
    .map((word) => {
      if (!word) return '';
      if (/^[0-9]+$/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function makeUniqueId(prefix, filename, usedIds) {
  const ext = path.extname(filename);
  const base = ext ? filename.slice(0, -ext.length) : filename;
  const normalized = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const stem = normalized || 'item';
  let candidate = `${prefix}_${stem}`;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${prefix}_${stem}_${suffix}`;
    suffix += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function compareFilenames(a, b) {
  const cmp = a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });
  if (cmp !== 0) return cmp;
  return a < b ? -1 : a > b ? 1 : 0;
}

function scanCategory(dirPath, prefix, supportedExtensions, urlBase) {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const allowed = new Set(supportedExtensions.map((ext) => ext.toLowerCase()));

  const filenames = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => {
      if (name.startsWith('.')) return false;
      const ext = path.extname(name).toLowerCase();
      return allowed.has(ext);
    })
    .sort(compareFilenames);

  const usedIds = new Set();
  return filenames.map((filename) => {
    const ext = path.extname(filename).toLowerCase();
    return {
      id: makeUniqueId(prefix, filename, usedIds),
      filename,
      title: formatDisplayTitle(filename),
      url: `${urlBase}/${encodeURIComponent(filename)}`,
      ext,
    };
  });
}

/**
 * Scan the build-time media root directory containing:
 * - tv/
 * - dj/
 * - memes/slap/
 * - birthday-band/ (legacy flat tracks + arrangement/ + 8 instrument stem folders)
 * Missing or empty folders cleanly return empty arrays.
 */
export function discoverMediaLibrary(mediaRootDir) {
  const tvDir = path.join(mediaRootDir, 'tv');
  const djDir = path.join(mediaRootDir, 'dj');
  const memesSlapDir = path.join(mediaRootDir, 'memes', 'slap');
  const birthdayBandDir = path.join(mediaRootDir, 'birthday-band');

  const tv = scanCategory(tvDir, 'tv', TV_SUPPORTED_EXTENSIONS, '/assets/media/tv');
  const dj = scanCategory(djDir, 'dj', DJ_SUPPORTED_EXTENSIONS, '/assets/media/dj');
  const slap = scanCategory(
    memesSlapDir,
    'meme_slap',
    MEME_SUPPORTED_EXTENSIONS,
    '/assets/media/memes/slap',
  );
  const birthdayBand = scanCategory(
    birthdayBandDir,
    'band',
    BAND_SUPPORTED_EXTENSIONS,
    '/assets/media/birthday-band',
  );
  const birthdayBandArrangement = scanCategory(
    path.join(birthdayBandDir, 'arrangement'),
    'band_arr',
    BAND_SUPPORTED_EXTENSIONS,
    '/assets/media/birthday-band/arrangement',
  );
  const birthdayBandEntrance = scanCategory(
    path.join(birthdayBandDir, 'entrance'),
    'band_entrance',
    BAND_SUPPORTED_EXTENSIONS,
    '/assets/media/birthday-band/entrance',
  );
  const birthdayBandPoppers = scanCategory(
    path.join(birthdayBandDir, 'party-poppers'),
    'band_popper',
    BAND_SUPPORTED_EXTENSIONS,
    '/assets/media/birthday-band/party-poppers',
  );
  const birthdayBandBalloons = scanCategory(
    path.join(birthdayBandDir, 'balloons'),
    'band_balloon',
    BAND_SUPPORTED_EXTENSIONS,
    '/assets/media/birthday-band/balloons',
  );

  const birthdayBandStems = {};
  for (const instrument of BIRTHDAY_BAND_INSTRUMENTS) {
    birthdayBandStems[instrument] = scanCategory(
      path.join(birthdayBandDir, instrument),
      `band_${instrument}`,
      BAND_SUPPORTED_EXTENSIONS,
      `/assets/media/birthday-band/${instrument}`,
    );
  }

  return {
    tv,
    dj,
    memes: {
      slap,
    },
    birthdayBand,
    birthdayBandArrangement,
    birthdayBandEntrance,
    birthdayBandPoppers,
    birthdayBandBalloons,
    birthdayBandStems,
  };
}

/**
 * Render the TypeScript manifest imported by both server validation and client UI.
 */
export function renderMediaManifestTs(library) {
  const tvJson = JSON.stringify(library.tv, null, 2);
  const djJson = JSON.stringify(library.dj, null, 2);
  const slapMemesJson = JSON.stringify(library.memes?.slap ?? [], null, 2);
  const birthdayBandJson = JSON.stringify(library.birthdayBand ?? [], null, 2);
  const birthdayBandArrJson = JSON.stringify(library.birthdayBandArrangement ?? [], null, 2);
  const birthdayBandEntranceJson = JSON.stringify(library.birthdayBandEntrance ?? [], null, 2);
  const birthdayBandPoppersJson = JSON.stringify(library.birthdayBandPoppers ?? [], null, 2);
  const birthdayBandBalloonsJson = JSON.stringify(library.birthdayBandBalloons ?? [], null, 2);
  const stemsObj = {};
  for (const instrument of BIRTHDAY_BAND_INSTRUMENTS) {
    stemsObj[instrument] = library.birthdayBandStems?.[instrument] ?? [];
  }
  const birthdayBandStemsJson = JSON.stringify(stemsObj, null, 2);

  return `// AUTO-GENERATED BY scripts/generate-media-manifest.mjs — DO NOT EDIT MANUALLY.
export type BandInstrument =
  | 'guitar'
  | 'piano'
  | 'drums'
  | 'trumpet'
  | 'saxophone'
  | 'violin'
  | 'accordion'
  | 'tambourine';

export interface TvMediaItem {
  id: string;
  filename: string;
  title: string;
  url: string;
  ext: string;
}

export interface DjMediaItem {
  id: string;
  filename: string;
  title: string;
  url: string;
  ext: string;
}

export interface MemeMediaItem {
  id: string;
  filename: string;
  title: string;
  url: string;
  ext: string;
}

export interface BirthdayBandMediaItem {
  id: string;
  filename: string;
  title: string;
  url: string;
  ext: string;
}

export const TV_MEDIA_ITEMS: readonly TvMediaItem[] = ${tvJson};

export const DJ_MEDIA_ITEMS: readonly DjMediaItem[] = ${djJson};

export const MEME_SLAP_ITEMS: readonly MemeMediaItem[] = ${slapMemesJson};

export const BIRTHDAY_BAND_MEDIA_ITEMS: readonly BirthdayBandMediaItem[] = ${birthdayBandJson};

export const BIRTHDAY_BAND_ARRANGEMENTS: readonly BirthdayBandMediaItem[] = ${birthdayBandArrJson};

export const BIRTHDAY_BAND_ENTRANCE_ITEMS: readonly BirthdayBandMediaItem[] = ${birthdayBandEntranceJson};

export const BIRTHDAY_BAND_POPPER_ITEMS: readonly BirthdayBandMediaItem[] = ${birthdayBandPoppersJson};

export const BIRTHDAY_BAND_BALLOON_ITEMS: readonly BirthdayBandMediaItem[] = ${birthdayBandBalloonsJson};

export const BIRTHDAY_BAND_STEMS: Record<BandInstrument, readonly BirthdayBandMediaItem[]> = ${birthdayBandStemsJson};
`;
}
