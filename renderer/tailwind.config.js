/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg: {
          primary: '#0a0a0a',
          secondary: '#111111',
          tertiary: '#1a1a1a',
          hover: '#222222'
        },
        border: {
          primary: '#2a2a2a',
          secondary: '#3a3a3a',
          focus: '#00d4aa'
        },
        text: {
          primary: '#f4f4f3',
          secondary: '#a0a0a0',
          muted: '#6a6a6a'
        },
        accent: {
          primary: '#00d4aa',
          secondary: '#00b899',
          hover: '#00ffcc',
          bg: 'rgba(0, 212, 170, 0.1)'
        },
        danger: {
          primary: '#ff4444',
          bg: 'rgba(255, 68, 68, 0.1)'
        },
        warning: {
          primary: '#ffaa00',
          bg: 'rgba(255, 170, 0, 0.1)'
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace']
      },
      borderRadius: {
        'xl': '12px',
        '2xl': '16px'
      },
      boxShadow: {
        'soft': '0 2px 8px rgba(0, 0, 0, 0.3)',
        'card': '0 4px 16px rgba(0, 0, 0, 0.4)',
        'glow': '0 0 20px rgba(0, 212, 170, 0.2)'
      }
    }
  },
  plugins: []
}