/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}", "./lib/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: { brand: { 50:"#eef2ff",100:"#e0e7ff",500:"#4f46e5",600:"#4338ca",700:"#3730a3",900:"#0f172a" }, ink: "#0b1220" },
      fontFamily: { sans: ["Inter","ui-sans-serif","system-ui","sans-serif"] },
    },
  },
  plugins: [],
};
