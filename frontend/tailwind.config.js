/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "sans-serif"],
      },
      colors: {
        canvas: "#EDEDEA",
        forest: "#1E3A2F",
        "forest-mid": "#1E5E3F",
        mint: "#7DD8B0",
        "mint-soft": "#E3F7EE",
        amberwarn: "#F5A46B",
        "amberwarn-soft": "#FEF0E6",
        hairline: "#E5E7EB",
        muted: "#6B7280",
      },
      borderRadius: {
        card: "16px",
        panel: "14px",
      },
      boxShadow: {
        lift: "0 10px 24px -10px rgba(30, 58, 47, 0.14), 0 2px 6px -2px rgba(30, 58, 47, 0.06)",
      },
    },
  },
  plugins: [],
};
