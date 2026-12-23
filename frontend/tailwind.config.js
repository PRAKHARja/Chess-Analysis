/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        cc: {
          bg: '#302e2b',
          panel: '#262421',
          inset: '#21201d',
          hover: '#3a3733',
          border: '#3d3a35',
          green: '#81b64c',
          greenDark: '#537b2c',
          text: '#e8e6e3',
          muted: '#a7a49e',
        },
      },
      fontFamily: {
        display: ['Montserrat', 'Inter', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
