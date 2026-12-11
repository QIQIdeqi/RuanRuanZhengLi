import { WX_CONFIG } from "./wx-config";
import { installTextDecoder } from "./utf8";

// 安卓微信没有 TextDecoder，Laya 解析 .glb 会报 "TextDecoder is not defined"；加载模型前补上
declare const GameGlobal: any;
if (typeof GameGlobal !== "undefined") installTextDecoder(GameGlobal);
installTextDecoder(globalThis);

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

/** 顶部（刘海/胶囊按钮上沿）与底部（Home 横条）要让开的高度，单位 CSS px。Web 用 ?safetop= / ?safebot= 模拟。 */
export function safeInsetsCss(): { top: number; bottom: number } {
  const wx = weixin();
  if (wx?.getSystemInfoSync) {
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const sa = info.safeArea;
      const menu = wx.getMenuButtonBoundingClientRect?.();
      const top = Math.max(sa?.top ?? 0, info.statusBarHeight ?? 0, menu?.top ?? 0);
      const bottom = sa && info.screenHeight ? Math.max(0, info.screenHeight - sa.bottom) : 0;
      return { top, bottom };
    } catch { /* 旧基础库：按无刘海处理 */ }
  }
  return { top: Number(launchParam("safetop")) || 0, bottom: Number(launchParam("safebot")) || 0 };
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
