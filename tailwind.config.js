/** @type {import('tailwindcss').Config} */
module.exports = {
  // NOTE: Update this to include the paths to all files that contain Nativewind classes.
  content: ["./app/**/*", "./components/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Poppins_400Regular'],
        medium: ['Poppins_500Medium'],
        semibold: ['Poppins_600SemiBold'],
        bold: ['Poppins_700Bold'],
      },
      colors: {
        primary: {
          DEFAULT: '#27C291',
          light: '#86EFAC',
          dark: '#01AF78',
        },
        accent: {
          blue: '#6AAAFF',
          red: '#FF6B6B',
          yellow: '#FFCC55',
          orange: '#FF8C50',
          purple: '#8979FF',
          gray: '#545454',
          textInput: '#F1F5F9',
        },
      }
    },
  },
  plugins: [],
}