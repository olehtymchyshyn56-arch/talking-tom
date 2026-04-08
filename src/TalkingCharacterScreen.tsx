import React, { useRef, useEffect, useState, useCallback } from 'react';
import { View, StyleSheet, Text, TouchableOpacity, Linking } from 'react-native';
import Rive, { Fit, Alignment, RiveRef } from 'rive-react-native';
import { Audio } from 'expo-av';

const STATE_MACHINE = 'State Machine 1';
const SILENCE_THRESHOLD_DB = -30;
const SILENCE_TIMEOUT_MS = 1000;
const PITCH_RATE = 1.5;
const METERING_INTERVAL_MS = 100;

type Phase = 'idle' | 'listening' | 'playing';

const RECORDING_OPTIONS: Audio.RecordingOptions = {
  isMeteringEnabled: true,
  android: {
    extension: '.m4a',
    outputFormat: Audio.AndroidOutputFormat.MPEG_4,
    audioEncoder: Audio.AndroidAudioEncoder.AAC,
    sampleRate: 44100,
    numberOfChannels: 1,
    bitRate: 128000,
  },
  ios: {
    extension: '.m4a',
    outputFormat: Audio.IOSOutputFormat.MPEG4AAC,
    audioQuality: Audio.IOSAudioQuality.HIGH,
    sampleRate: 44100,
    numberOfChannels: 1,
    bitRate: 128000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {},
};

export default function TalkingCharacterScreen() {
  const riveRef = useRef<RiveRef>(null);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseRef = useRef<Phase>('idle');
  const mountedRef = useRef(true);
  /** expo-av: only one Recording at a time — queue all create/stop paths. */
  const recordingChainRef = useRef(Promise.resolve());

  const [phase, setPhase] = useState<Phase>('idle');
  const [micDenied, setMicDenied] = useState(false);

  const updatePhase = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  const setRiveInputs = useCallback((hear: boolean, talk: boolean) => {
    try {
      riveRef.current?.setInputState(STATE_MACHINE, 'Hear', hear);
      riveRef.current?.setInputState(STATE_MACHINE, 'Talk', talk);
    } catch {}
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopCurrentRecording = useCallback(async () => {
    const rec = recordingRef.current;
    recordingRef.current = null;
    if (rec) {
      try {
        const status = await rec.getStatusAsync();
        if (status.canRecord) {
          await rec.stopAndUnloadAsync();
        }
      } catch {}
    }
  }, []);

  const enqueueRecording = useCallback((work: () => Promise<void>) => {
    recordingChainRef.current = recordingChainRef.current.then(work).catch((e) => {
      console.warn('recording op failed:', e);
    });
  }, []);

  const startMonitoring = useCallback(() => {
    enqueueRecording(async () => {
      if (!mountedRef.current) return;

      await stopCurrentRecording();

      const perm = await Audio.getPermissionsAsync();
      if (!perm.granted) {
        const req = await Audio.requestPermissionsAsync();
        if (!req.granted) {
          setMicDenied(true);
          return;
        }
      }
      setMicDenied(false);

      updatePhase('idle');
      setRiveInputs(false, false);

      try {
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: true,
          playsInSilentModeIOS: true,
          shouldDuckAndroid: true,
          playThroughEarpieceAndroid: false,
        });

        const { recording } = await Audio.Recording.createAsync(
          RECORDING_OPTIONS,
          undefined,
          METERING_INTERVAL_MS,
        );

        if (!mountedRef.current) {
          await recording.stopAndUnloadAsync();
          return;
        }

        recordingRef.current = recording;
        recording.setOnRecordingStatusUpdate((status) => {
          if (!mountedRef.current) return;
          onMetering(status);
        });
      } catch (e) {
        console.warn('startMonitoring failed:', e);
      }
    });
  }, [enqueueRecording, stopCurrentRecording]);

  const startCapture = useCallback(() => {
    enqueueRecording(async () => {
      await stopCurrentRecording();

      if (!mountedRef.current) return;

      const perm = await Audio.getPermissionsAsync();
      if (!perm.granted) {
        const req = await Audio.requestPermissionsAsync();
        if (!req.granted) {
          setMicDenied(true);
          return;
        }
      }

      updatePhase('listening');
      setRiveInputs(true, false);

      try {
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: true,
          playsInSilentModeIOS: true,
          shouldDuckAndroid: true,
          playThroughEarpieceAndroid: false,
        });

        const { recording } = await Audio.Recording.createAsync(
          RECORDING_OPTIONS,
          undefined,
          METERING_INTERVAL_MS,
        );

        if (!mountedRef.current) {
          await recording.stopAndUnloadAsync();
          return;
        }

        recordingRef.current = recording;
        recording.setOnRecordingStatusUpdate((status) => {
          if (!mountedRef.current) return;
          onMetering(status);
        });
      } catch (e) {
        console.warn('startCapture failed:', e);
        startMonitoring();
      }
    });
  }, [enqueueRecording, stopCurrentRecording, startMonitoring]);

  const playBack = useCallback(async (uri: string) => {
    if (!mountedRef.current) return;

    updatePhase('playing');
    setRiveInputs(false, true);

    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
      });

      const { sound } = await Audio.Sound.createAsync({ uri });

      await sound.setRateAsync(PITCH_RATE, false);

      sound.setOnPlaybackStatusUpdate((status) => {
        if (!status.isLoaded) return;
        if (status.didJustFinish) {
          sound.unloadAsync();
          if (mountedRef.current) {
            startMonitoring();
          }
        }
      });

      await sound.playAsync();
    } catch (e) {
      console.warn('playBack failed:', e);
      if (mountedRef.current) {
        startMonitoring();
      }
    }
  }, []);

  const stopAndPlay = useCallback(() => {
    enqueueRecording(async () => {
      clearSilenceTimer();

      const rec = recordingRef.current;
      recordingRef.current = null;

      if (!rec) {
        startMonitoring();
        return;
      }

      try {
        await rec.stopAndUnloadAsync();
        const uri = rec.getURI();
        if (uri) {
          await playBack(uri);
        } else {
          startMonitoring();
        }
      } catch (e) {
        console.warn('stopAndPlay failed:', e);
        startMonitoring();
      }
    });
  }, [enqueueRecording, startMonitoring, playBack]);

  const onMetering = useCallback((status: Audio.RecordingStatus) => {
    if (!status.isRecording || status.metering === undefined) return;

    const current = phaseRef.current;
    if (current === 'playing') return;

    const isVoice = status.metering > SILENCE_THRESHOLD_DB;

    if (current === 'idle') {
      if (isVoice) {
        phaseRef.current = 'listening';
        updatePhase('listening');
        setRiveInputs(true, false);
        startCapture();
      }
    } else if (current === 'listening') {
      if (isVoice) {
        clearSilenceTimer();
      } else if (!silenceTimerRef.current) {
        silenceTimerRef.current = setTimeout(() => {
          silenceTimerRef.current = null;
          stopAndPlay();
        }, SILENCE_TIMEOUT_MS);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    startMonitoring();

    return () => {
      mountedRef.current = false;
      clearSilenceTimer();
      stopCurrentRecording();
    };
  }, [startMonitoring]);

  return (
    <View style={styles.container}>
      {micDenied ? (
        <View style={styles.permissionBanner}>
          <Text style={styles.permissionTitle}>Microphone access needed</Text>
          <Text style={styles.permissionHint}>
            On Android you may need to allow access in the system dialog, or turn it on in Settings.
          </Text>
          <View style={styles.permissionActions}>
            <TouchableOpacity
              style={styles.permissionButton}
              onPress={() => {
                setMicDenied(false);
                startMonitoring();
              }}
            >
              <Text style={styles.permissionButtonText}>Allow</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.permissionButton, styles.permissionButtonSecondary]}
              onPress={() => Linking.openSettings()}
            >
              <Text style={styles.permissionButtonText}>Settings</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      <View style={styles.characterContainer}>
        <Rive
          ref={riveRef}
          source={require('../assets/character.riv')}
          stateMachineName={STATE_MACHINE}
          fit={Fit.Contain}
          alignment={Alignment.BottomCenter}
          style={styles.character}
          autoplay
          onError={(e) => console.warn('Rive error:', e)}
        />
      </View>
       
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#d6e2ea',
  },
  permissionBanner: {
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 12,
    backgroundColor: '#E8F4FA',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#B8CCD6',
  },
  permissionTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#2C4A5A',
    marginBottom: 8,
  },
  permissionHint: {
    fontSize: 14,
    color: '#4A6B7A',
    lineHeight: 20,
    marginBottom: 14,
  },
  permissionActions: {
    flexDirection: 'row',
    gap: 10,
  },
  permissionButton: {
    flex: 1,
    backgroundColor: '#3D7A94',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  permissionButtonSecondary: {
    backgroundColor: '#6B8F9E',
  },
  permissionButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  characterContainer: {
    flex: 1,
    paddingTop: 60,
  },
  character: {
    flex: 1,
  },
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 50,
    paddingTop: 16,
    gap: 10,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  dotIdle: {
    backgroundColor: '#8EAAB9',
  },
  dotListening: {
    backgroundColor: '#E74C3C',
  },
  dotPlaying: {
    backgroundColor: '#2ECC71',
  },
  statusText: {
    fontSize: 16,
    color: '#4A6B7A',
    fontWeight: '500',
    letterSpacing: 0.5,
  },
});
