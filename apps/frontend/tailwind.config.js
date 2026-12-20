/** @type {import('tailwindcss').Config} */
// Brand palette taken from the Patriot Finance logo (patriotfinance.site):
// navy #07152F, royal blue #12346B, patriot red #C9263A, gold #D9B56D.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Logo gold. 500 is the brand gold used for highlights/active states.
        gold: {
          DEFAULT: '#D9B56D',
          50: '#FCF8EF',
          100: '#F7EEDA',
          200: '#EFDDB5',
          300: '#E8CD93',
          400: '#E0C181',
          500: '#D9B56D',
          600: '#C49A47',
          700: '#A17A2F',
          800: '#7A5C24',
          900: '#5A4419',
        },
        // Navy-tinted neutrals: the whole app's greys now lean toward the
        // logo's navy, and the darkest steps ARE the logo navy/royal blue.
        ink: {
          50: '#F5F7FB',
          100: '#E9EDF5',
          200: '#D7DEEB',
          300: '#B9C3D8',
          400: '#8592AD',
          500: '#5D6B89',
          600: '#3F4D6B',
          700: '#25375A',
          800: '#0B1F45',
          900: '#07152F',
        },
        // Logo red, used for danger/error states.
        red: {
          50: '#FDF2F3',
          100: '#FBE3E6',
          200: '#F6C3CA',
          500: '#E03A4F',
          600: '#C9263A',
          700: '#A81C2F',
          800: '#87172A',
        },
        navy: {
          900: '#07152F',
          950: '#040D1F',
        },
        royal: {
          500: '#2A5BB0',
          700: '#12346B',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
