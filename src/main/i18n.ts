import { app } from "electron";
import { prefs } from "./store";

/**
 * The few strings main shows itself (the tray menu, the taskbar buttons, file dialogs, the browser sign-in question),
 * in the interface's language: Settings → App → Language, "auto" following the system like the window.
 */
export type Lang = "en" | "ru" | "uk";

export function lang(): Lang {
  const p = prefs().language;
  if (p === "en" || p === "ru" || p === "uk") return p;
  const locale = app.getLocale();
  if (/^uk\b/i.test(locale)) return "uk";
  return /^ru\b/i.test(locale) ? "ru" : "en";
}

const en = {
  nothingPlaying: "Nothing playing",
  play: "Play",
  pause: "Pause",
  next: "Next",
  previous: "Previous",
  show: "Show sc player",
  quit: "Quit",
  playlistsFile: "sc player playlists",
  textFile: "Text",

  signInAsk: "Sign in with the SoundCloud account from your browser?",
  signInAskDetail: "A sign-in link came from your browser. Go on only if you just clicked the “sc player sign-in” bookmark.",
  signIn: "Sign in",
  cancel: "Cancel",
};

const ru: typeof en = {
  nothingPlaying: "Ничего не играет",
  play: "Играть",
  pause: "Пауза",
  next: "Следующий",
  previous: "Предыдущий",
  show: "Показать sc player",
  quit: "Выйти",
  playlistsFile: "Плейлисты sc player",
  textFile: "Текст",

  signInAsk: "Войти с аккаунтом SoundCloud из вашего браузера?",
  signInAskDetail: "Из браузера пришла ссылка для входа. Продолжайте, только если вы сейчас нажали закладку «sc player sign-in».",
  signIn: "Войти",
  cancel: "Отмена",
};

const uk: typeof en = {
  nothingPlaying: "Нічого не грає",
  play: "Грати",
  pause: "Пауза",
  next: "Далі",
  previous: "Попередній",
  show: "Показати sc player",
  quit: "Вийти",
  playlistsFile: "Плейлисти sc player",
  textFile: "Текст",

  signInAsk: "Увійти з обліковим записом SoundCloud із вашого браузера?",
  signInAskDetail: "З браузера надійшло посилання для входу. Продовжуйте, лише якщо ви щойно натиснули закладку «sc player sign-in».",
  signIn: "Увійти",
  cancel: "Скасувати",
};

const dicts: Record<Lang, typeof en> = { en, ru, uk };

/** the strings in the language chosen now */
export const m = () => dicts[lang()];
