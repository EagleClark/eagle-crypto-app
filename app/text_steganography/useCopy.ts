import { useState } from "react";

export function useCopy() {
  const [text, setText] = useState('');

  const copy = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }

    // 旧环境 / 非安全上下文的降级方案
    if (typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();

      try {
        document.execCommand('copy');
      } finally {
        textarea.remove();
      }
    }
  };

  return [text, setText, copy] as const;
}
