import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Earthy agri palette
        forest: {
          50: '#eef5f0', 100: '#d5e8db', 200: '#acd1b8', 300: '#7db394', 400: '#4f9270',
          500: '#2f7554', 600: '#215d42', 700: '#1a4a35', 800: '#143a2a', 900: '#0f2b20', 950: '#081a13',
        },
        wheat: {
          50: '#fbf7ec', 100: '#f5ebcc', 200: '#ebd598', 300: '#e0bc62', 400: '#d6a53d',
          500: '#c08a26', 600: '#a06c1e', 700: '#7d521c', 800: '#62411b', 900: '#4f3519',
        },
        cream: { DEFAULT: '#f7f5ef', 100: '#fbfaf6', 200: '#efece2', 300: '#e3ded0' },
        charcoal: {
          DEFAULT: '#23272a', 50: '#f4f5f5', 100: '#e4e6e7', 200: '#c9cdcf', 300: '#a3a9ad',
          400: '#767e83', 500: '#5a6267', 600: '#454b50', 700: '#363b3f', 800: '#2a2e31', 900: '#1d2023', 950: '#131517',
        },
        clay: { 500: '#b5543c', 600: '#97422e' },
      },
      fontFamily: {
        sans: ['ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', '"Helvetica Neue"', 'Arial', '"Noto Sans"', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', '"Liberation Mono"', 'monospace'],
      },
      borderRadius: { lg: '0.625rem', md: '0.5rem', sm: '0.375rem' },
      boxShadow: { card: '0 1px 2px rgba(20,30,25,0.06), 0 1px 1px rgba(20,30,25,0.04)' },
    },
  },
  plugins: [],
};
export default config;
