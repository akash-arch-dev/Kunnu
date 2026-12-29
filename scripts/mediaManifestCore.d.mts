export type BandInstrument =
  | 'guitar'
  | 'piano'
  | 'drums'
  | 'trumpet'
  | 'saxophone'
  | 'violin'
  | 'accordion'
  | 'tambourine';

export interface MediaLibraryEntry {
  id: string;
  filename: string;
  title: string;
  url: string;
  ext: string;
}

export interface DiscoveredMediaLibrary {
  tv: MediaLibraryEntry[];
  dj: MediaLibraryEntry[];
  memes: {
    slap: MediaLibraryEntry[];
  };
  birthdayBand: MediaLibraryEntry[];
  birthdayBandArrangement: MediaLibraryEntry[];
  birthdayBandEntrance?: MediaLibraryEntry[];
  birthdayBandPoppers?: MediaLibraryEntry[];
  birthdayBandBalloons?: MediaLibraryEntry[];
  birthdayBandStems: Record<BandInstrument, MediaLibraryEntry[]>;
}

export const TV_SUPPORTED_EXTENSIONS: readonly string[];
export const DJ_SUPPORTED_EXTENSIONS: readonly string[];
export const MEME_SUPPORTED_EXTENSIONS: readonly string[];
export const BAND_SUPPORTED_EXTENSIONS: readonly string[];
export const BIRTHDAY_BAND_INSTRUMENTS: readonly BandInstrument[];

export function formatDisplayTitle(filename: string): string;
export function discoverMediaLibrary(mediaRootDir: string): DiscoveredMediaLibrary;
export function renderMediaManifestTs(library: DiscoveredMediaLibrary): string;
