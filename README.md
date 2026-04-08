## Requirements and how they’re met

| Requirement | Implementation |
|-------------|----------------|
| **Expo + rive-react-native** | **Expo SDK 54**; character animation via **`rive-react-native`**, states driven from code (`TalkingCharacterScreen.tsx`). |
| **Recording starts automatically when loudness exceeds a threshold** | In **monitoring** mode, **metering** from `expo-av` is watched; when the level goes above **`SILENCE_THRESHOLD_DB`**, capture starts (`startCapture`). |
| **Stops automatically after ~1 s of silence** | In **listening** mode, when the level drops below the threshold, a **`SILENCE_TIMEOUT_MS` (1000 ms)** timer starts; if it fires without voice returning, **`stopAndPlay()`** runs. |
| **Playback pitch higher than the original** | After recording stops, playback uses **`Audio.Sound` + `setRateAsync(PITCH_RATE, …)`** (default **`PITCH_RATE` = 1.5**) — faster playback, so the perceived pitch goes up. |
| **Microphone permission handled correctly** | **`App.tsx`** — permission before the main screen; **`TalkingCharacterScreen`** — `getPermissionsAsync` / `requestPermissionsAsync` before recording, UI hint if denied. **`app.json`** — platform strings and **expo-av** plugin. |
| **No servers or external services** | The whole audio path is local: record to cache, play from `uri`. No APIs, cloud, or analytics. |

## Short flow

The app keeps recording in a low “monitoring” mode and reads metering. When you speak louder than the threshold, it switches to a capture pass. After about a second of silence, it stops and plays the clip back faster, then goes back to monitoring.

**Note:** `expo-av` only allows one native `Recording` at a time — the code **queues** start/stop/create so those paths don’t overlap.

## Stack (why this)

- **expo-av** — recording, metering, playback with rate; fits the Expo toolchain.
- **expo-status-bar**, **expo-system-ui** — status bar styling and `userInterfaceStyle` without noisy `prebuild` warnings.
- **TypeScript** — typed recording status and fewer mistakes in async callbacks.

## Setup

```bash
npm install
npx expo prebuild
npx expo run:ios   # or run:android
```

On Android, **`android/local.properties`** must set **`sdk.dir=...`** to your Android SDK.

## Constants in code

File **`src/TalkingCharacterScreen.tsx`**:

| Constant | Default | Purpose |
|----------|---------|---------|
| `SILENCE_THRESHOLD_DB` | `-30` | “That counts as voice.” Metering scale differs on Android — lower if needed (e.g. toward `-50`). |
| `SILENCE_TIMEOUT_MS` | `1000` | How long silence lasts before stop + playback. |
| `PITCH_RATE` | `1.5` | Playback speed multiplier (chipmunk effect). |
| `METERING_INTERVAL_MS` | `100` | How often the level updates. |

## Testing

I tested on a physical **iOS** device (not only the simulator): mic input and playback are more predictable on real hardware than on an emulator.
