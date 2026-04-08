import { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Audio } from 'expo-av';
import { StatusBar } from 'expo-status-bar';
import TalkingCharacterScreen from './src/TalkingCharacterScreen';

export default function App() {
  const [permission, setPermission] = useState<boolean | null>(null);

  useEffect(() => {
    Audio.requestPermissionsAsync().then(({ granted }) => {
      setPermission(granted);
    });
  }, []);

  if (permission === null) {
    return (
      <View style={styles.splash}>
        <StatusBar style="dark" />
      </View>
    );
  }

  if (!permission) {
    return (
      <View style={styles.splash}>
        <Text style={styles.title}>Microphone Required</Text>
        <Text style={styles.subtitle}>
          This app needs microphone access to listen and repeat your voice.
          Please grant access in Settings.
        </Text>
        <StatusBar style="dark" />
      </View>
    );
  }

  return (
    <>
      <TalkingCharacterScreen />
      <StatusBar style="dark" />
    </>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: '#D5E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#2C3E50',
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 15,
    color: '#5D7A8A',
    textAlign: 'center',
    lineHeight: 22,
  },
});
