/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}", "./lib/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        // Indigo primary scale
        brand: {
          50: "#eef2ff", 100: "#e0e7ff", 200: "#c7d2fe", 300: "#a5b4fc",
          400: "#818cf8", 500: "#6366f1", 600: "#4f46e5", 700: "#4338ca",
          800: "#3730a3", 900: "#312e81", 950: "#1e1b4b",
        },
        // Violet accent (gradient partner for brand)
        accent: {
          50: "#f5f3ff", 100: "#ede9fe", 200: "#ddd6fe", 300: "#c4b5fd",
          400: "#a78bfa", 500: "#8b5cf6", 600: "#7c3aed", 700: "#6d28d9",
          800: "#5b21b6", 900: "#4c1d95", 950: "#2e1065",
        },
        ink: "#0b1220",
        canvas: "#f6f7fb",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-sora)", "Sora", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(15,23,42,0.04), 0 4px 16px -6px rgba(15,23,42,0.07)",
        lift: "0 12px 32px -12px rgba(15,23,42,0.18), 0 4px 10px -4px rgba(79,70,229,0.12)",
        pop: "0 20px 48px -16px rgba(15,23,42,0.28), 0 6px 16px -6px rgba(15,23,42,0.12)",
        glow: "0 0 0 1px rgba(99,102,241,0.16), 0 16px 36px -14px rgba(124,58,237,0.5)",
        primary: "0 1px 2px rgba(79,70,229,0.25), 0 10px 24px -10px rgba(124,58,237,0.6)",
      },
      backgroundImage: {
        "gradient-primary": "linear-gradient(120deg, #4f46e5 0%, #7c3aed 100%)",
        "gradient-soft": "linear-gradient(135deg, #eef2ff 0%, #f5f3ff 100%)",
      },
    },
  },
  plugins: [],
};
