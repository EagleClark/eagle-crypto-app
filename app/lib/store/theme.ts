import { create } from 'zustand';
import { theme } from 'antd';

interface ThemeStore {
  theme: 'light' | 'dark';
  algorithm: typeof theme.darkAlgorithm | typeof theme.defaultAlgorithm;
  init: () => void;
  switchTheme: () => void;
}

function getStoredTheme(): ThemeStore['theme'] {
  if (typeof window === 'undefined') {
    return 'dark';
  }

  const storedTheme = window.localStorage.getItem('theme');

  return storedTheme === 'light' || storedTheme === 'dark' ? storedTheme : 'dark';
}

function getAlgorithm(currentTheme: ThemeStore['theme']) {
  return currentTheme === 'light' ? theme.defaultAlgorithm : theme.darkAlgorithm;
}

export const useTheme = create<ThemeStore>()((set) => {
  return {
    theme: 'dark',
    algorithm: theme.darkAlgorithm,
    init: () => set(() => {
      const currentTheme = getStoredTheme();

      return {
        theme: currentTheme,
        algorithm: getAlgorithm(currentTheme),
      };
    }),
    switchTheme: () => set((state) => {
      const nextTheme = state.theme === 'dark' ? 'light' : 'dark';

      if (typeof window !== 'undefined') {
        window.localStorage.setItem('theme', nextTheme);
      }

      return {
        theme: nextTheme,
        algorithm: getAlgorithm(nextTheme),
      };
    }),
  }
});
