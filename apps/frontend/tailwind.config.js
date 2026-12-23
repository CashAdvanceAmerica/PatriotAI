/** @type {import('tailwindcss').Config} */
// Brand palette from the Cash Advance America website (cashadvanceamerica.site,
// app/globals.css): navy #0a1a40, royal #14356e/#2c62be, red #c8102e, gold #d6a63e/#b5801d.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Logo gold. 500 is the brand gold used for highlights/active states.
        gold: {
          DEFAULT: '#D6A63E',
          50: '#FCF7EC',
          100: '#F8ECCF',
          200: '#F0D89F',
          300: '#E6C26E',
          400: '#DDB052',
          500: '#D6A63E',
          600: '#B5801D',
          700: '#8A5F12',
          800: '#6A4810',
          900: '#4D350C',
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
          800: '#0F2555',
          900: '#0A1A40',
        },
        // Logo red, used for danger/error states.
        red: {
          50: '#FDF2F3',
          100: '#FCE4E7',
          200: '#F8C3CA',
          500: '#E11D34',
          600: '#C8102E',
          700: '#9A0C22',
          800: '#6D0818',
        },
        navy: {
          800: '#0F2555',
          900: '#0A1A40',
          950: '#050F28',
        },
        royal: {
          500: '#2C62BE',
          700: '#14356E',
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
