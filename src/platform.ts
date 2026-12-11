import { WX_CONFIG } from "./wx-config";

const runtime = globalThis as any;
const weixin = () => runtime.wx || runtime.window?.wx;

/** Mini Games have launch queries, while the web preview has a URL. */
export function launchParam(name: string): string | undefined {
  const wx = weixin();
  if (wx?.getLaunchOptionsSync) {
    const value = wx.getLaunchOptionsSync().query?.[name];
    return value == null ? undefined : String(value);
  }
  const search = runtime.location?.search || runtime.window?.location?.search || "";
  for (const pair of search.replace(/^\?/, "").split("&")) {
    const split = pair.indexOf("=");
    const key = split < 0 ? pair : pair.slice(0, split);
    if (key === name) {
      try { return decodeURIComponent((split < 0 ? "" : pair.slice(split + 1)).replace(/\+/g, " ")); }
      catch { return undefined; }
    }
  }
  return undefined;
}

export function clientPixelsPerStage(canvas: any, stageWidth: number, clientWidth: number): number {
  const width = typeof canvas?.getBoundingClientRect === "function" ? canvas.getBoundingClientRect().width : clientWidth;
  return width > 0 && stageWidth > 0 ? width / stageWidth : 1;
}

export const rewardIsPlaceholder = !WX_CONFIG.rewardedVideoAdUnitId;
export type RewardResult = "rewarded" | "placeholder" | "cancelled" | "failed" | "busy";
let rewardedAd: any;
let rewardPending = false;

export function requestItemReward(): Promise<RewardResult> {
  if (rewardPending) return Promise.resolve("busy");
  if (rewardIsPlaceholder) return Promise.resolve("placeholder");
  const wx = weixin();
  if (!wx?.createRewardedVideoAd) return Promise.resolve("failed");
  try {
    rewardedAd ||= wx.createRewardedVideoAd({ adUnitId: WX_CONFIG.rewardedVideoAdUnitId });
  } catch (error) {
    console.warn("RR_AD_CREATE_FAILED", error);
    return Promise.resolve("failed");
  }
  rewardPending = true;
  return new Promise<RewardResult>((resolve) => {
    let finished = false;
    const finish = (result: RewardResult) => {
      if (finished) return;
      finished = true;
      for (const [method, listener] of [["offClose", onClose], ["offError", onError]] as const) {
        try { rewardedAd[method](listener); }
        catch (error) { console.warn("RR_AD_CLEANUP_FAILED", method, error); }
      }
      rewardPending = false;
      resolve(result);
    };
    const onClose = (result?: { isEnded?: boolean }) => finish(result?.isEnded === true ? "rewarded" : "cancelled");
    const onError = (error: unknown) => {
      console.warn("RR_AD_FAILED", error);
      finish("failed");
    };
    try {
      rewardedAd.onClose(onClose);
      rewardedAd.onError(onError);
      Promise.resolve(rewardedAd.load()).then(() => {
        if (!finished) return rewardedAd.show();
      }).catch(onError);
    } catch (error) { onError(error); }
  });
}
