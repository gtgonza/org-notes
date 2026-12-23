import { useEffect, useRef, useState } from 'react';
import type { AppSettings } from './types';
import { loadAppSettings, saveAppSettings } from './lib/db';
import { clampEditorFontSize } from './lib/fontSize';
import { loadPersonalDictionary, type PersonalDictionary } from './lib/dictionary';

export function usePreferences() {
  const [dictionary, setDictionary] = useState<PersonalDictionary>(loadPersonalDictionary);
  const [settings, setSettings] = useState<AppSettings>(loadAppSettings);
  const settingsRef = useRef<AppSettings>(settings);
  const dictionaryRef = useRef<PersonalDictionary>(dictionary);
  settingsRef.current = settings;
  dictionaryRef.current = dictionary;
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.style.setProperty('--editor-font-size', `${clampEditorFontSize(settings.editorFontSize)}px`);
    saveAppSettings(settings);
  }, [settings]);

  return {settings,setSettings,settingsRef,dictionary,setDictionary,dictionaryRef};
}
