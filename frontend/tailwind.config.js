/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg:       "#080c0f",
        bg2:      "#0d1217",
        bg3:      "#111820",
        border:   "#1a2a35",
        green:    "#00ff88",
        amber:    "#ffaa00",
        danger:   "#ff3344",
        cyan:     "#00d4ff",
      },
      fontFamily: {
        mono:  ["'Share Tech Mono'", "monospace"],
        head:  ["'Orbitron'", "sans-serif"],
        body:  ["'Rajdhani'", "sans-serif"],
      },
    },
  },
  plugins: [],
};