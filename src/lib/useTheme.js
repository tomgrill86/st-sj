import { useTheme as usePreference } from 'next-themes';

export function useTheme() {
  const { theme: preference, resolvedTheme: theme, setTheme } = usePreference();
  const toggle = () => setTheme(theme === 'dark' ? 'light' : 'dark');
  return { preference, theme, toggle, setTheme };
}
