/* AWprox X ad and tracker blocking (runs in the service worker, before the proxy engine).
 * Ad auctions and cookie syncing make most of the requests on ad-funded pages: now.gg's game page made 3,190 requests in
 * 40 seconds and 76 of them were now.gg's own. Through a proxy every one of those is rewritten and relayed, so answering
 * them here, at once and without any network, is the biggest speed-up for those sites. Settings > Proxy > "Block ads and
 * trackers" turns it off; the switch lives in Cache Storage so it survives the worker being restarted. */
(function (root) {
  const CONTROL = 'awx-assets-control';
  const OFF_KEY = '/__awx_block/off';
  const PAUSE_KEY = '/__awx_block/pause'; // set while a game screen is open: now.gg will not start a game when its ads are blocked
  // Whole registrable domains (every subdomain is blocked too). Ad exchanges, ad servers, cookie-sync and ad-tracking
  // hosts only: content CDNs, logins, payments and consent tools are deliberately left out so sites keep working.
  const DOMAINS = `
    doubleclick.net googlesyndication.com googleadservices.com googletagservices.com google-analytics.com 2mdn.net adservice.google.com
    amazon-adsystem.com adnxs.com rubiconproject.com pubmatic.com openx.net openxcdn.net casalemedia.com indexww.com criteo.com criteo.net
    adsrvr.org bidswitch.net 3lift.com triplelift.com sharethrough.com 33across.com tynt.com yieldmo.com smartadserver.com sascdn.com
    adform.net teads.tv taboola.com outbrain.com media.net mgid.com revcontent.com sonobi.com lijit.com sovrn.com gumgum.com seedtag.com
    onetag-sys.com 1rx.io richaudience.com 360yield.com improvedigital.com sitescout.com contextweb.com smaato.net fwmrm.net stackadapt.com
    cpmstar.com postrelease.com deepintent.com iqzone.com iqzonertb.live kueezrtb.com vidazoo.com connatix.com vdo.ai aditude.io aditude.cloud
    adkernel.com admixer.net adtelligent.com betweendigital.com ad.gt optable.co bidr.io presage.io inmobi.com cootlogix.com eskimi.com
    openwebmp.com nextmillmedia.com yellowblue.io minutemedia-prebid.com a-mo.net syncingbridge.com tappx.com pixad.com.tr measureadv.com
    rbstsystems.live undertone.com sparteo.com admanmedia.com pmbmonetize.live cognitivlabs.com adtarget.com.tr ingage.tech omnitagjs.com
    loopme.me ipredictive.com ccgateway.net iionads.com marphezis.com bricks-co.com bluevoox.com sundaysky.com mfadsrvr.com vistarsagency.com
    amspbs.com startappnetwork.com adentifi.com blismedia.com trustedstack.com ymmobi.com mediagotechnology.com ads-tinyorbit.com copper6.com
    anyrtb.com acuityplatform.com smilewanted.com onaudience.com mxptint.net hadronid.net krushmedia.com rtb-oveeo.com thecas.xyz gamoshi.io
    smartytouch.co chocolateplatform.com iqm.com colossusssp.com cadent.com company-target.com adotmob.com pro-market.net balance-x.com
    technoratimedia.com drift-pixel.ai driftpixel.live digitalaudience.io ottadvisors.com lunamedia.live escalax.io ck-ie.com gammaplatform.com
    pacvue.com p7cloud.net adgrx.com advolve.io rtbscale.com loudecho.ai appier.net rtb-stellormedia.com adstanding.com anonymised.io
    rtbwise.com nrich.ai shb-sync.com serverbid.com adtech.ink nexverse.ai pinklion.io playdigo.com ortb.net mountain.com brand-display.com
    groovinads.com hybrid.ai pubeasy.io bidgx.com servenobid.com avads.net thrtle.com rtactivate.com rqtrk.eu sportradarserving.com kargo.com
    the-ozone-project.com dotomi.com tribalfusion.com simpli.fi turn.com mathtag.com w55c.net media6degrees.com rfihub.com ml314.com
    liadm.com rlcdn.com pippio.com tapad.com agkn.com crwdcntrl.net demdex.net everesttech.net eyeota.net semasio.net intentiq.com
    clickagy.com id5-sync.com eu-1-id5-sync.com id5-tech.io quantserve.com quantcount.com scorecardresearch.com moatads.com
    adsafeprotected.com doubleverify.com creativecdn.com adroll.com zedo.com yieldlove.com adthrive.com mediavine.com infolinks.com
    chitika.com bidvertiser.com popads.net popcash.net propellerads.com propellerclick.com exoclick.com exosrv.com juicyads.com adsterra.com
    a-ads.com adcash.com hilltopads.net clickadu.com trafficstars.com onclickads.net cloudflareinsights.com analytics.yahoo.com ads.linkedin.com
    bat.bing.com adx.opera.com ssp.disqus.com`;
  const HOSTS = new Set(DOMAINS.split(/\s+/).filter(Boolean));
  const stats = { blocked: 0 };

  /** True when the host or any parent domain of it is on the list. */
  function blockedHost(host) {
    let h = String(host || '').toLowerCase().replace(/\.$/, '');
    while (h.includes('.')) {
      if (HOSTS.has(h)) return true;
      h = h.slice(h.indexOf('.') + 1);
    }
    return false;
  }

  function blockedUrl(url) {
    try { const u = new URL(url); return (u.protocol === 'https:' || u.protocol === 'http:') && blockedHost(u.hostname); } catch { return false; }
  }

  let flag = { at: 0, on: true };
  async function enabled() {
    if (Date.now() - flag.at < 1500) return flag.on;
    let on = true;
    try {
      const c = await caches.open(CONTROL);
      const pause = await c.match(PAUSE_KEY);
      on = !(await c.match(OFF_KEY)) && !(pause && Date.now() < (Number(await pause.text()) || 0));
    } catch { /* storage unavailable: keep blocking */ }
    flag = { at: Date.now(), on };
    return on;
  }

  /** What a blocked request gets: an empty page for frames (the ad slot stays blank), a network error for the rest. */
  function answer(request) {
    stats.blocked++;
    const doc = request.mode === 'navigate' || request.destination === 'iframe' || request.destination === 'document';
    return doc ? new Response(null, { status: 204, headers: { 'x-awx-blocked': '1' } }) : Response.error(); // 204 must have no body
  }

  if (typeof addEventListener === 'function') addEventListener('message', (e) => { if (e.data?.type === 'awx:block-flags') flag = { at: 0, on: true }; });

  const api = { CONTROL, OFF_KEY, PAUSE_KEY, HOSTS, stats, blockedHost, blockedUrl, enabled, answer };
  root.AwxBlock = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
