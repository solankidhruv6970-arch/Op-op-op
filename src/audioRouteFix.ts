// On Android, a WebView microphone opened with echoCancellation switches the phone into
// "call mode": Suhani's voice then plays on the CALL volume instead of the MEDIA volume.
// Turning the browser echo canceller off for the native app keeps playback on the media stream,
// so the music/media volume slider controls her voice.
import { isAndroidNative } from "./plugins/phoneControl";

if (typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function" && isAndroidNative()) {
  const md = navigator.mediaDevices;
  const original = md.getUserMedia.bind(md);
  md.getUserMedia = (constraints?: MediaStreamConstraints) => {
    if (constraints && constraints.audio) {
      const base = typeof constraints.audio === "object" ? constraints.audio : {};
      return original({ ...constraints, audio: { ...base, echoCancellation: false } });
    }
    return original(constraints);
  };
}
