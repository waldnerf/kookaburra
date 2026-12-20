import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: '#0B0B0A', 2: '#151513', 3: '#22221F' }, // dominant surface
        paper: { DEFAULT: '#F2EDE3', dim: '#B9B3A6', faint: '#7A766C' },
        signal: { DEFAULT: '#FF7F3E', deep: '#D9541A' }, // the single accent: the logo's mid orange
      },
      fontFamily: {
        display: ['"Fraunces Variable"', 'Georgia', 'serif'],
        sans: ['"Hanken Grotesk Variable"', 'system-ui', 'sans-serif'],
      },
      minHeight: { tap: '44px' },
      minWidth: { tap: '44px' },
    },
  },
  plugins: [],
};
export default config;
