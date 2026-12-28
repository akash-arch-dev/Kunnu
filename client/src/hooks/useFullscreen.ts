import { useCallback, useEffect, useState } from 'react';

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

/**
 * Manages native Fullscreen API with a safe CSS expanded fallback when
 * running inside restricted iframes or browsers without native support.
 */
export function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const doc = document as FullscreenDocument;
    const sync = () => {
      const nativeActive = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(nativeActive);
    };
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as FullscreenDocument;
    const root = document.documentElement as FullscreenElement;

    const nativeActive = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    if (nativeActive) {
      try {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } catch {
        // Fallback state toggle if browser blocks exit call
        setIsFullscreen(false);
      }
      return;
    }

    try {
      if (root.requestFullscreen) {
        await root.requestFullscreen();
        setIsFullscreen(true);
        return;
      }
      if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
        setIsFullscreen(true);
        return;
      }
    } catch {
      // Gracefully fall through to expanded mode when iframe disallows native fullscreen.
    }

    setIsFullscreen((prev) => !prev);
  }, []);

  return { isFullscreen, toggleFullscreen };
}
