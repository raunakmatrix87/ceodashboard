/**
 * TrackCargoService.js
 * REST client for TrackCargo API (trackcargo.co/developer).
 * All calls are routed through the BTP App Router proxy:
 *   /trackcargo/* → TRACKCARGO_API BTP Destination → https://trackcargo.co
 * The API key is injected server-side from the Destination Additional Headers.
 *
 * Endpoints used:
 *   GET /api/v1/client-orders/sea/overview
 *   GET /api/v1/client-orders/air/overview
 *   GET /api/v1/client-orders/sea
 *   GET /api/v1/client-orders/air
 *   GET /api/v1/client-orders/recent
 *   GET /api/v1/client-orders/{id}/tracking
 *   POST /api/v1/client-orders/create
 */
sap.ui.define([
  "sap/ui/base/Object",
  "sap/m/MessageToast"
], function (BaseObject, MessageToast) {
  "use strict";

  var BASE = "/trackcargo"; // App Router strips prefix and proxies to trackcargo.co

  return BaseObject.extend("com.company.ceodashboard.service.TrackCargoService", {

    constructor: function () {
      this._apiKey = ""; // For local dev only — on BTP, key comes from Destination
    },

    /** Inject API key for local development (not needed on BTP) */
    setApiKey: function (sKey) { this._apiKey = sKey; },

    /** GET sea overview KPIs */
    getSeaOverview: function () {
      return this._get("/api/v1/client-orders/sea/overview")
        .then(function (r) { return r.overview || r.data || r || {}; });
    },

    /** GET air overview KPIs */
    getAirOverview: function () {
      return this._get("/api/v1/client-orders/air/overview")
        .then(function (r) { return r.overview || r.data || r || {}; });
    },

    /** GET all sea orders */
    getSeaOrders: function () {
      return this._get("/api/v1/client-orders/sea")
        .then(function (r) { return r.orders || r.data || r || []; });
    },

    /** GET all air orders */
    getAirOrders: function () {
      return this._get("/api/v1/client-orders/air")
        .then(function (r) { return r.orders || r.data || r || []; });
    },

    /** GET recent orders (sea + air combined) */
    getRecentOrders: function (nLimit) {
      return this._get("/api/v1/client-orders/recent", { limit: nLimit || 100 })
        .then(function (r) { return r.orders || r.data || r || []; });
    },

    /** GET live tracking events for a single order */
    getOrderTracking: function (sOrderId) {
      return this._get("/api/v1/client-orders/" + encodeURIComponent(sOrderId) + "/tracking")
        .then(function (r) { return r.tracking || r.data || r || {}; });
    },

    /** POST create a new tracking order */
    createOrder: function (oPayload) {
      return this._post("/api/v1/client-orders/create", {
        type:           oPayload.type,
        trackingNumber: oPayload.trackingNumber,
        carrier:        oPayload.carrier,
        reference:      oPayload.reference   || "",
        description:    oPayload.description || ""
      });
    },

    /**
     * Combined overview: both sea + air overviews merged into one object.
     */
    getCombinedOverview: function () {
      return Promise.all([this.getSeaOverview(), this.getAirOverview()])
        .then(function (aR) {
          var s = aR[0] || {}, a = aR[1] || {};
          return {
            totalShipments: (s.total     || 0) + (a.total     || 0),
            delayed:        (s.delayed   || 0) + (a.delayed   || 0),
            onTime:         (s.onTime    || 0) + (a.onTime    || 0),
            inTransit:      (s.inTransit || 0) + (a.inTransit || 0),
            seaTotal:       s.total      || 0,
            airTotal:       a.total      || 0,
            seaDelayed:     s.delayed    || 0,
            airDelayed:     a.delayed    || 0
          };
        });
    },

    /**
     * Full delay analytics: sea + air orders merged, compute:
     *   - OTR, avg delay, carrier breakdown, lane breakdown, delayed list
     */
    getDelayAnalytics: function () {
      var that = this;
      return Promise.all([this.getSeaOrders(), this.getAirOrders()])
        .then(function (aR) {
          return that._computeMetrics(aR[0] || [], aR[1] || []);
        });
    },

    // ─── Internal ────────────────────────────────────────────

    _computeMetrics: function (aSea, aAir) {
      var aAll = aSea.concat(aAir);
      var nDelayed = 0, nTotal = aAll.length, fDelaySum = 0;
      var oCarrier = {}, oLane = {};
      var aDelayed = [];

      aAll.forEach(function (o) {
        var st  = (o.status || o.trackingStatus || "").toLowerCase();
        var bD  = st.includes("delay") || o.isDelayed === true ||
                  (parseFloat(o.delayDays || 0) > 0);
        var nD  = parseFloat(o.delayDays || o.delay_days || 0);
        var sCr = o.carrier || o.shippingLine || o.carrierName || "Unknown";
        var sP  = o.portOfLoading    || o.origin      || o.pol || "?";
        var sQ  = o.portOfDischarge  || o.destination || o.pod || "?";
        var sLn = sP + " → " + sQ;

        if (bD) {
          nDelayed++;
          fDelaySum += nD;
          aDelayed.push({
            orderId:    o.orderId || o.id || "—",
            reference:  o.reference || o.blNumber || o.awbNumber || "—",
            carrier:    sCr,
            mode:       (o.type || o.mode || "sea").toUpperCase(),
            pol:        sP, pod: sQ,
            delayDays:  Math.round(nD),
            eta:        o.eta || o.estimatedArrival || "—",
            status:     o.status || "Delayed",
            statusState:"Error",
            isDelayed:  true
          });
        }

        // Carrier map
        if (!oCarrier[sCr]) { oCarrier[sCr] = { carrier: sCr, delayed: 0, total: 0 }; }
        oCarrier[sCr].total++;
        if (bD) { oCarrier[sCr].delayed++; }

        // Lane map
        if (!oLane[sLn]) { oLane[sLn] = { lane: sLn, pol: sP, pod: sQ, delayed: 0, total: 0 }; }
        oLane[sLn].total++;
        if (bD) { oLane[sLn].delayed++; }
      });

      var fOTR = nTotal ? Math.round(((nTotal - nDelayed) / nTotal) * 100) : 100;
      var fAvg = nDelayed ? Math.round(fDelaySum / nDelayed) : 0;

      var enrich = function (o) {
        o.delayRate      = o.total ? Math.round((o.delayed / o.total) * 100) : 0;
        o.delayRateState = o.delayRate > 30 ? "Error" : o.delayRate > 15 ? "Warning" : "Success";
        return o;
      };

      var aCarriers = Object.values(oCarrier).map(enrich)
        .sort(function (a, b) { return b.delayed - a.delayed; }).slice(0, 10);
      var aLanes = Object.values(oLane).map(enrich)
        .sort(function (a, b) { return b.delayed - a.delayed; }).slice(0, 8);

      aDelayed.sort(function (a, b) { return b.delayDays - a.delayDays; });

      return {
        totalShipments:  nTotal,
        delayed:         nDelayed,
        onTimeRate:      fOTR,
        avgDelayDays:    fAvg,
        onTimeRateState: fOTR >= 90 ? "Success" : fOTR >= 75 ? "Warning" : "Error",
        seaOrders:       aSea.length,
        airOrders:       aAir.length,
        carrierBreakdown:aCarriers,
        laneBreakdown:   aLanes,
        recentDelays:    aDelayed.slice(0, 25)
      };
    },

    _get: function (sPath, oParams) {
      var sUrl = BASE + sPath;
      if (oParams && Object.keys(oParams).length) {
        sUrl += "?" + Object.keys(oParams)
          .map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(oParams[k]); })
          .join("&");
      }
      return this._fetch(sUrl, "GET");
    },

    _post: function (sPath, oBody) {
      return this._fetch(BASE + sPath, "POST", oBody);
    },

    _fetch: function (sUrl, sMethod, oBody) {
      var oHeaders = { "Accept": "application/json" };
      if (this._apiKey) { oHeaders["Authorization"] = "Bearer " + this._apiKey; }
      if (oBody)        { oHeaders["Content-Type"]  = "application/json"; }

      return fetch(sUrl, {
        method:      sMethod,
        headers:     oHeaders,
        body:        oBody ? JSON.stringify(oBody) : undefined,
        credentials: "same-origin"
      }).then(function (r) {
        if (!r.ok) {
          return r.text().then(function (t) {
            var msg = t;
            try { msg = JSON.parse(t).message || t; } catch (e) {}
            throw new Error("TrackCargo " + r.status + ": " + msg);
          });
        }
        return r.json();
      }).catch(function (e) {
        jQuery.sap.log.error("[TrackCargoService] " + e.message);
        throw e;
      });
    }
  });
});
