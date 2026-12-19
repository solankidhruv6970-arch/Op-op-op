export async function playPCM(base64Data: string, volume: number = 1.0): Promise<void> {
  let audioCtx: AudioContext | null = null;
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) {
      console.warn("AudioContext not supported");
      return;
    }
    audioCtx = new AudioContextClass({ sampleRate: 24000 });
    if (audioCtx.state === "suspended") {
      await audioCtx.resume().catch(() => {});
    }

    const binaryString = atob(base64Data);
    const len = binaryString.length;
    if (len < 2) {
      try { audioCtx.close(); } catch {}
      return;
    }

    let bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    // If audio is wrapped in a 44-byte RIFF/WAV header, strip header before PCM decoding
    if (
      bytes.length > 44 &&
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46    // F
    ) {
      bytes = bytes.subarray(44);
    }

    const evenByteLen = bytes.length - (bytes.length % 2);
    if (evenByteLen < 2) {
      try { audioCtx.close(); } catch {}
      return;
    }

    const numSamples = evenByteLen / 2;
    const dataView = new DataView(bytes.buffer, bytes.byteOffset, evenByteLen);
    const audioBuffer = audioCtx.createBuffer(1, numSamples, 24000);
    const channelData = audioBuffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
      channelData[i] = dataView.getInt16(i * 2, true) / 32768.0;
    }

    const source = audioCtx.createBufferSource();
    source.buffer = audioBuffer;

    const gainNode = audioCtx.createGain();
    gainNode.gain.value = volume;

    source.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    if (audioCtx.state !== "running") {
      try {
        audioCtx.close();
      } catch {}
      return;
    }

    source.start();

    const maxWaitMs = Math.max(2000, Math.ceil(audioBuffer.duration * 1000) + 1500);
    return new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(fallbackTimer);
        try {
          audioCtx?.close();
        } catch {}
        resolve();
      };
      const fallbackTimer = setTimeout(done, maxWaitMs);
      source.onended = done;
    });
  } catch (error) {
    console.error("Error playing audio:", error);
    try {
      audioCtx?.close();
    } catch {}
  }
}
