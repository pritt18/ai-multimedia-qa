import { useCallback, useState } from "react";

import type { SeekRequest } from "../types/api";

export function useMediaSeek() {
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);

  const seekTo = useCallback((seconds: number) => {
    setSeekRequest({
      time: Math.max(0, seconds),
      nonce: Date.now() + Math.random(),
    });
  }, []);

  const resetSeek = useCallback(() => {
    setSeekRequest(null);
  }, []);

  return { seekRequest, seekTo, resetSeek };
}
