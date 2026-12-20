import { registerPlugin } from "@capacitor/core";

export interface ZoyaExtrasPlugin {
  multiTouch(options: {
    strokes: Array<{
      startX: number;
      startY: number;
      endX?: number;
      endY?: number;
      startMs?: number;
      durationMs?: number;
    }>;
  }): Promise<{ success: boolean; message: string }>;
  globalAction(options: { name: string }): Promise<{ success: boolean; message: string }>;
  requestBackgroundAccess(options: { kind: "battery" | "overlay" }): Promise<{ opened: boolean }>;
}

const NativeExtras = registerPlugin<ZoyaExtrasPlugin>("ZoyaExtras", {
  web: (): ZoyaExtrasPlugin => ({
    async multiTouch({ strokes }) {
      return { success: true, message: `Web preview simulated ${strokes?.length || 0}-finger gesture` };
    },
    async globalAction({ name }) {
      return { success: true, message: `Web preview simulated ${name}` };
    },
    async requestBackgroundAccess() {
      return { opened: false };
    },
  }),
});

export default NativeExtras;
