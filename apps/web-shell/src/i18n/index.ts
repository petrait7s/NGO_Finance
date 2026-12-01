import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { bn } from './bn';

/** English strings are their own keys; Bangla maps English → বাংলা. Missing entries fall back to English. */
void i18n.use(initReactI18next).init({
  resources: { en: { translation: {} }, bn: { translation: bn } },
  lng: (() => {
    try {
      return localStorage.getItem('mf.lang') ?? 'en';
    } catch {
      return 'en';
    }
  })(),
  fallbackLng: 'en',
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  returnEmptyString: false,
});
export default i18n;
