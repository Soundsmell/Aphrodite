export const CORE_NETWORK_RULES = `
! Core trackers & ad networks
||doubleclick.net^
||googlesyndication.com^
||googleadservices.com^
||adservice.google.com^
||adservice.google.co.kr^
||google-analytics.com^
||googletagmanager.com^
||analytics.google.com^
||pagead2.googlesyndication.com^
||tpc.googlesyndication.com^
||s0.2mdn.net^
||adnxs.com^
||criteo.com^
||criteo.net^
||taboola.com^
||outbrain.com^
||pubmatic.com^
||rubiconproject.com^
||openx.net^
||casalemedia.com^
||amazon-adsystem.com^
||ads.yahoo.com^
||adsafeprotected.com^
||moatads.com^
||scorecardresearch.com^
||quantserve.com^
||hotjar.com^
||clarity.ms^
! YouTube ad telemetry & ad delivery endpoints
||youtube.com/api/stats/ads^
||youtube.com/pagead/^
||youtube.com/ptracking^
||youtube.com/get_midroll_^
||youtube.com/pcs/activeview^
||googlevideo.com/videogoodput^
||youtube.com/youtubei/v1/player/ad_break^
! Korean ad networks
||ad.naver.com^
||tivan.naver.com^
||siape.veta.naver.com^
||ad.daum.net^
||track.tiara.kakao.com^
||dable.io^
||ads-optima.com^
`.trim();

export const GENERIC_COSMETIC_CSS = `
ins.adsbygoogle,
[id^="google_ads_iframe"],
[id^="div-gpt-ad"],
.adsbygoogle {
  display: none !important;
}
`.trim();

export const YOUTUBE_COSMETIC_CSS = `
#player-ads,
#masthead-ad,
.video-ads,
.ytp-ad-module,
.ytp-ad-overlay-container,
.ytp-ad-image-overlay,
.ytp-ad-text-overlay,
ytd-ad-slot-renderer,
ytd-in-feed-ad-layout-renderer,
ytd-promoted-sparkles-web-renderer,
ytd-display-ad-renderer,
ytd-companion-slot-renderer,
ytd-statement-banner-renderer,
ytd-banner-promo-renderer,
ytd-reel-video-renderer:has(ytd-ad-slot-renderer),
tp-yt-paper-dialog:has(ytd-enforcement-message-view-model) {
  display: none !important;
}
`.trim();

export const YOUTUBE_SCRIPTLET_SOURCE = `
(() => {
  if (window.__aphroditeYtAdShield) return;
  window.__aphroditeYtAdShield = true;

  const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];

  const sanitizeObject = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    for (const k of AD_KEYS) {
      if (k in obj) {
        if (k === 'adBreakHeartbeatParams') {
          delete obj[k];
        } else if (Array.isArray(obj[k])) {
          obj[k] = [];
        } else {
          delete obj[k];
        }
      }
    }
    return obj;
  };

  const sanitizePayload = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    sanitizeObject(obj);
    if (obj.playerResponse && typeof obj.playerResponse === 'object') {
      sanitizeObject(obj.playerResponse);
    }
    if (Array.isArray(obj.onResponseReceivedEndpoints)) {
      for (const ep of obj.onResponseReceivedEndpoints) {
        if (ep && typeof ep === 'object') sanitizeObject(ep);
      }
    }
    return obj;
  };

  const origParse = JSON.parse;
  JSON.parse = function (...args) {
    const res = origParse.apply(this, args);
    return sanitizePayload(res);
  };

  if (typeof Response !== 'undefined' && Response.prototype && Response.prototype.json) {
    const origJson = Response.prototype.json;
    Response.prototype.json = function (...args) {
      return origJson.apply(this, args).then((data) => sanitizePayload(data));
    };
  }

  let initialResp = window.ytInitialPlayerResponse;
  if (initialResp) sanitizePayload(initialResp);
  try {
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      get() {
        return initialResp;
      },
      set(val) {
        initialResp = sanitizePayload(val);
      }
    });
  } catch {}

  let mutedByShield = false;

  const skipActiveAd = () => {
    const player = document.querySelector('#movie_player');
    if (!player) return;
    const video = player.querySelector('video');
    if (player.classList.contains('ad-showing')) {
      if (video && Number.isFinite(video.duration) && video.duration > 0) {
        if (!video.muted) {
          mutedByShield = true;
          video.muted = true;
        }
        video.currentTime = Math.max(video.currentTime, video.duration - 0.05);
      }
      const skipBtn = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern');
      if (skipBtn instanceof HTMLElement) {
        skipBtn.click();
      }
    } else if (mutedByShield && video) {
      mutedByShield = false;
      video.muted = false;
    }
  };

  const installObserver = () => {
    if (!document.body) return;
    const observer = new MutationObserver(() => {
      skipActiveAd();
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class']
    });
    skipActiveAd();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installObserver, { once: true });
  } else {
    installObserver();
  }
})();
`.trim();
