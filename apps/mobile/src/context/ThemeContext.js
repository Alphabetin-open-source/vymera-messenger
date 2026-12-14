import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const light = {
  bg: '#FFFFFF',
  chatBg: '#ECE5DD',
  header: '#00A66B',
  headerText: '#FFFFFF',
  text: '#111111',
  sub: '#667781',
  card: '#FFFFFF',
  inputBar: '#F0F2F5',
  input: '#FFFFFF',
  incoming: '#FFFFFF',
  outgoing: '#DCF8C6',
  tab: '#FFFFFF',
  border: '#ECECEC',
  search: '#F0F2F5',
};

const dark = {
  bg: '#0B141A',
  chatBg: '#0B141A',
  header: '#1F2C34',
  headerText: '#E9EDEF',
  text: '#E9EDEF',
  sub: '#8696A0',
  card: '#111B21',
  inputBar: '#1F2C34',
  input: '#2A3942',
  incoming: '#1F2C34',
  outgoing: '#005C4B',
  tab: '#1F2C34',
  border: '#222D34',
  search: '#1F2C34',
};

const ThemeContext = createContext({
  isDark: false,
  colors: light,
  setDarkMode: () => {},
});

export function ThemeProvider({ children }) {
  const system = useColorScheme();
  const [mode, setMode] = useState('system');

  useEffect(() => {
    AsyncStorage.getItem('@dark_mode_enabled').then((value) => {
      if (value === 'true') setMode('dark');
      else if (value === 'false') setMode('light');
      else setMode('system');
    }).catch(() => {});
  }, []);

  const setDarkMode = async (value) => {
    const next = value ? 'dark' : 'light';
    setMode(next);
    await AsyncStorage.setItem('@dark_mode_enabled', JSON.stringify(value));
  };

  const isDark = mode === 'system' ? system === 'dark' : mode === 'dark';
  const colors = isDark ? dark : light;
  const value = useMemo(() => ({ isDark, colors, setDarkMode, mode }), [isDark, mode]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
