export type Theme = "system" | "light" | "dark";

export const THEME_KEY = "autoswitch.theme";

/** Runs before the page paints, so a saved choice doesn't flash the other theme first. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
