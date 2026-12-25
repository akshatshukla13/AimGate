/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: '#5edf81',
        'primary-container': '#2db55d',
        'primary-fixed': '#7cfc9b',
        'primary-fixed-dim': '#5edf81',
        'inverse-primary': '#006d31',
        'on-primary': '#003916',
        'on-primary-container': '#003f19',
        'on-primary-fixed': '#00210a',
        'on-primary-fixed-variant': '#005323',

        secondary: '#ffdb9d',
        'secondary-container': '#feb700',
        'secondary-fixed': '#ffdea8',
        'secondary-fixed-dim': '#ffba20',
        'on-secondary': '#412d00',
        'on-secondary-container': '#6b4b00',
        'on-secondary-fixed': '#271900',
        'on-secondary-fixed-variant': '#5e4200',

        tertiary: '#ffb3ac',
        'tertiary-container': '#ff7269',
        'tertiary-fixed': '#ffdad6',
        'tertiary-fixed-dim': '#ffb3ac',
        'on-tertiary': '#680008',
        'on-tertiary-container': '#72000a',
        'on-tertiary-fixed': '#410003',
        'on-tertiary-fixed-variant': '#930010',

        background: '#131313',
        surface: '#131313',
        'surface-dim': '#131313',
        'surface-bright': '#3a3939',
        'surface-variant': '#353534',
        'surface-tint': '#5edf81',
        'surface-container-lowest': '#0e0e0e',
        'surface-container-low': '#1c1b1b',
        'surface-container': '#201f1f',
        'surface-container-high': '#2a2a2a',
        'surface-container-highest': '#353534',
        'on-surface': '#e5e2e1',
        'on-surface-variant': '#bccaba',
        'on-background': '#e5e2e1',

        outline: '#879486',
        'outline-variant': '#3d4a3e',

        error: '#ffb4ab',
        'error-container': '#93000a',
        'on-error': '#690005',
        'on-error-container': '#ffdad6',

        'inverse-surface': '#e5e2e1',
        'inverse-on-surface': '#313030',
      },
      fontFamily: {
        headline: ['Manrope Variable', 'sans-serif'],
        body: ['Inter Variable', 'sans-serif'],
        label: ['Inter Variable', 'sans-serif'],
      },
      borderRadius: {
        DEFAULT: '0.25rem',
        lg: '0.5rem',
        xl: '0.75rem',
        full: '9999px',
      },
    },
  },
  plugins: [],
}

