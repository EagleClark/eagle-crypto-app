import { useState } from "react";
import { copyToClipboard } from "../lib/platform/clipboard";

export function useCopy() {
  const [text, setText] = useState('');

  const copy = async () => {
    await copyToClipboard(text);
  };

  return [text, setText, copy] as const;
}
