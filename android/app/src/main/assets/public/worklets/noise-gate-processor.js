/**
 * AudioWorkletProcessor for Suhani Voice Purification.
 * - Calibrates ambient noise floor during the first ~1000 ms (1 second).
 * - Computes frame RMS and applies adaptive threshold based on sensitivity level ("low" | "medium" | "high").
 * - Opens immediately when speech exceeds threshold and stays open for ~300 ms hangover after speech drops.
 * - Never drops words mid-speech and preserves a reserved hook point for future voice-print filtering.
 */
class SuhaniNoiseGateProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const processorOptions = (options && options.processorOptions) || {};
    this.enabled = processorOptions.enabled !== false;
    this.level = ["low", "medium", "high"].includes(processorOptions.level)
      ? processorOptions.level
      : "medium";

    this.targetSampleRate = sampleRate || 16000;
    this.calibrationSamplesTarget = Math.round(this.targetSampleRate * 1.0); // 1 second
    this.hangoverSamplesTarget = Math.round(this.targetSampleRate * 0.3); // 300 ms
    this.calibrationSamplesCount = 0;
    this.calibrationRmsHistory = [];
    this.isCalibrating = true;

    this.ambientFloorRms = 0.006;
    this.hangoverRemaining = 0;
    this.gateOpen = false;

    this.port.onmessage = (event) => {
      const msg = event && event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "config") {
        if (typeof msg.enabled === "boolean") {
          this.enabled = msg.enabled;
        }
        if (["low", "medium", "high"].includes(msg.level)) {
          this.level = msg.level;
        }
      } else if (msg.type === "recalibrate") {
        this.calibrationSamplesCount = 0;
        this.calibrationRmsHistory = [];
        this.isCalibrating = true;
        this.hangoverRemaining = 0;
        this.gateOpen = false;
      }
    };
  }

  getThreshold() {
    const floor = this.ambientFloorRms;
    if (this.level === "high") {
      return Math.max(0.024, Math.min(0.125, floor * 3.4));
    }
    if (this.level === "low") {
      return Math.max(0.008, Math.min(0.055, floor * 1.65));
    }
    // medium (default)
    return Math.max(0.014, Math.min(0.085, floor * 2.35));
  }

  updateAmbientFloorFromCalibration(rms) {
    this.calibrationRmsHistory.push(rms);
    // Use lower 70th percentile / trimmed median so brief coughs during 1s calibration don't skew floor
    const sorted = this.calibrationRmsHistory.slice().sort((a, b) => a - b);
    const keepCount = Math.max(1, Math.floor(sorted.length * 0.7));
    let sum = 0;
    for (let i = 0; i < keepCount; i++) {
      sum += sorted[i];
    }
    this.ambientFloorRms = Math.max(0.002, Math.min(0.045, sum / keepCount));
  }

  process(inputs) {
    const inputList = inputs && inputs[0];
    if (!inputList || inputList.length === 0) {
      return true;
    }
    const channelData = inputList[0];
    if (!channelData || channelData.length === 0) {
      return true;
    }

    let sumSquares = 0;
    for (let i = 0; i < channelData.length; i++) {
      const s = channelData[i];
      sumSquares += s * s;
    }
    const rms = Math.sqrt(sumSquares / channelData.length);

    if (this.isCalibrating) {
      this.calibrationSamplesCount += channelData.length;
      this.updateAmbientFloorFromCalibration(rms);
      if (this.calibrationSamplesCount >= this.calibrationSamplesTarget) {
        this.isCalibrating = false;
      }
    } else if (!this.gateOpen) {
      // Slow background floor tracking during confirmed silence
      this.ambientFloorRms = this.ambientFloorRms * 0.985 + Math.min(rms, 0.04) * 0.015;
    }

    const openThreshold = this.getThreshold();
    const closeThreshold = openThreshold * 0.82;

    if (!this.enabled) {
      this.gateOpen = true;
      this.hangoverRemaining = 0;
    } else {
      const activeThreshold = this.gateOpen ? closeThreshold : openThreshold;
      if (rms >= activeThreshold) {
        // Immediate open & reset 300ms hangover
        this.gateOpen = true;
        this.hangoverRemaining = this.hangoverSamplesTarget;
      } else if (this.hangoverRemaining > 0) {
        this.gateOpen = true;
        this.hangoverRemaining = Math.max(0, this.hangoverRemaining - channelData.length);
      } else {
        this.gateOpen = false;
      }
    }

    // Copy samples only when gate is open so closed-gate noise isn't forwarded to Gemini
    const payload = this.gateOpen ? new Float32Array(channelData) : null;
    this.port.postMessage(
      {
        type: "audioFrame",
        gateOpen: this.gateOpen,
        rms,
        threshold: openThreshold,
        ambientFloorRms: this.ambientFloorRms,
        calibrating: this.isCalibrating,
        samples: payload,
      },
      payload ? [payload.buffer] : []
    );

    return true;
  }
}

registerProcessor("suhani-noise-gate-processor", SuhaniNoiseGateProcessor);
