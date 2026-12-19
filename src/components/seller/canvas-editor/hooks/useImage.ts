// Simple useImage hook for Konva — loads an HTMLImageElement from a URL
import { useState, useEffect } from "react";

export default function useImage(
  url: string,
): [HTMLImageElement | undefined, "loading" | "loaded" | "failed"] {
  const [state, setState] = useState<{
    image: HTMLImageElement | undefined;
    status: "loading" | "loaded" | "failed";
  }>({ image: undefined, status: "loading" });

  useEffect(() => {
    if (!url) {
      setState({ image: undefined, status: "failed" });
      return;
    }
    setState({ image: undefined, status: "loading" });
    const img = new window.Image();
    img.onload = () => setState({ image: img, status: "loaded" });
    img.onerror = () => setState({ image: undefined, status: "failed" });
    img.src = url;
  }, [url]);

  return [state.image, state.status];
}
