export const THEMES = {
  predefinito: "Predefinito",
  latte: "Catppuccin Latte",
  frappe: "Catppuccin Frappé",
  macchiato: "Catppuccin Macchiato",
  mocha: "Catppuccin Mocha",
};
export type Theme = keyof typeof THEMES;

/** index.html reads this before the first paint, so the page never flashes in another theme. */
const REMEMBER = "theme";

export function theme(): Theme {
  const saved = document.documentElement.dataset.theme ?? "";
  return saved in THEMES ? (saved as Theme) : "predefinito";
}

export function setTheme(name: Theme) {
  document.documentElement.dataset.theme = name;
  localStorage.setItem(REMEMBER, name);
}
