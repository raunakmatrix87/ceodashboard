/**
 * InventoryService.js
 * com.company.ceodashboard.service.InventoryService
 * ─────────────────────────────────────────────────────────────────────────────
 * Central service for all SAP MM Inventory OData calls.
 * All oModel.read() calls for inventory live here — no controller calls OData directly.
 *
 * Standard SAP APIs used (no CAPM, no custom ABAP):
 *
 *   API_MATERIAL_STOCK_SRV      — A_MaterialStock
 *     Current unrestricted, blocked, quality inspection, and in-transit stock
 *     by material / plant / storage location.
 *     Activate via /IWFND/MAINT_SERVICE: API_MATERIAL_STOCK_SRV
 *
 *   MM_PUR_PO_MAINT_V2_SRV      — PurchaseOrderItems (reused from procurement)
 *     Open inbound PO items per material → used for projected cover calculation.
 *
 *   MM_MATDOC_0001 / MM_MATDOC_SRV — MaterialDocumentItem
 *     Material movement history (goods issues, consumption postings).
 *     Movement types used:
 *       201 — GI for cost centre (consumption)
 *       261 — GI for production order
 *       551 — GI for scrapping
 *       101 — GR from purchase order
 *     Activate via /IWFND/MAINT_SERVICE: MM_MATDOC_0001
 *
 * Consumption analytics are computed client-side from movement history:
 *   - Average daily consumption (trailing 30d, 90d, 12-month windows)
 *   - Consumption standard deviation (variability risk)
 *   - Days of cover = current unrestricted stock ÷ avg daily consumption
 *   - Projected cover = (current stock + open PO qty) ÷ avg daily consumption
 * ─────────────────────────────────────────────────────────────────────────────
 */
sap.ui.define([
  "sap/ui/base/Object",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/ui/model/Sorter"
], function (BaseObject, Filter, FilterOperator, Sorter) {
  "use strict";

  // Movement type groups for consumption vs receipt analysis
  var CONSUMPTION_MVTS = ["201","261","551","601","201","281","201"];
  var RECEIPT_MVTS     = ["101","501","561"];

  return BaseObject.extend("com.company.ceodashboard.service.InventoryService", {

    /**
     * @param {sap.ui.core.UIComponent} oComponent
     */
    constructor: function (oComponent) {
      this._inv  = oComponent.getModel("inventory");   // API_MATERIAL_STOCK_SRV
      this._proc = oComponent.getModel("procurement"); // MM_PUR_PO_MAINT_V2_SRV (reused)
      this._doc  = oComponent.getModel("matdoc");      // MM_MATDOC_0001
    },

    // ═══════════════════════════════════════════════════════════════════════
    // CURRENT STOCK  (API_MATERIAL_STOCK_SRV / A_MaterialStock)
    // ═══════════════════════════════════════════════════════════════════════

    /**
     * Fetch current stock for all materials (or filtered by plant/material group).
     * @param {object} [oOpts]
     * @param {string} [oOpts.plant]           Filter by plant
     * @param {string} [oOpts.material]        Filter by single material
     * @param {string} [oOpts.top=500]
     * @returns {Promise<object>}  { results: [A_MaterialStock] }
     */
    getCurrentStock: function (oOpts) {
      oOpts = oOpts || {};
      var aF = [];
      if (oOpts.plant)    { aF.push(new Filter("Plant",    FilterOperator.EQ, oOpts.plant));    }
      if (oOpts.material) { aF.push(new Filter("Material", FilterOperator.EQ, oOpts.material)); }

      return this._read(this._inv, "/A_MatlStkInAcctMod", {
        filters: aF,
        urlParameters: {
          "$top":    oOpts.top || "500",
          "$select": [
            "Material","Plant","StorageLocation","Batch",
            "MaterialBaseUnit",
            "MatlWrhsStkQtyInMatlBaseUnit",
            "InventoryStockType"
            // "BlockedStockQuantity",
            // "QualityInspectionStockQuantity",
            // "StockInTransitQuantity",
            // "RestrictedUseStockQuantity",
            // "IssuedForProductionQuantity"
          ].join(",")
        }
      });
    },

    /**
     * Fetch MRP/reorder data — reorder point, safety stock, planned delivery time.
     * Used to compute reorder risk and safety stock compliance.
     */
    getMRPData: function (oOpts) {
      oOpts = oOpts || {};
      var aF = [];
      if (oOpts.plant) { aF.push(new Filter("Plant", FilterOperator.EQ, oOpts.plant)); }
      return this._read(this._inv, "/A_PlantMaterialForecast", {
        filters: aF,
        urlParameters: {
          "$top":    oOpts.top || "500",
          "$select": [
            "Material","Plant",
            "ReorderThresholdQuantity","SafetyStockQuantity",
            "MaximumStockQuantity","PlannedDeliveryDurationInDays"
          ].join(",")
        }
      });
    },

    // ═══════════════════════════════════════════════════════════════════════
    // MATERIAL MOVEMENT HISTORY  (MM_MATDOC_0001 / MaterialDocumentItem)
    // ═══════════════════════════════════════════════════════════════════════

    /**
     * Fetch goods movement history for consumption analysis.
     * Returns all GI (consumption) postings for a date range.
     *
     * @param {object} oOpts
     * @param {Date}   oOpts.dateFrom   Start of history window
     * @param {Date}   oOpts.dateTo     End of history window (default: today)
     * @param {string} [oOpts.plant]
     * @param {string} [oOpts.material]
     * @param {string} [oOpts.top=2000]
     */
    getMovementHistory: function (oOpts) {
      oOpts = oOpts || {};
      var oFrom = oOpts.dateFrom || this._monthsAgo(12);
      var oTo   = oOpts.dateTo   || new Date();
      var aF    = [
        new Filter("PostingDate", FilterOperator.GE, oFrom),
        new Filter("PostingDate", FilterOperator.LE, oTo)
      ];

      // Filter to GI movement types (consumption)
      aF.push(new Filter({
        filters: [
          new Filter("GoodsMovementType", FilterOperator.EQ, "201"),
          new Filter("GoodsMovementType", FilterOperator.EQ, "261"),
          new Filter("GoodsMovementType", FilterOperator.EQ, "551"),
          new Filter("GoodsMovementType", FilterOperator.EQ, "601"),
          new Filter("GoodsMovementType", FilterOperator.EQ, "281")
        ],
        and: false
      }));

      if (oOpts.plant)    { aF.push(new Filter("Plant",    FilterOperator.EQ, oOpts.plant));    }
      if (oOpts.material) { aF.push(new Filter("Material", FilterOperator.EQ, oOpts.material)); }

      return this._read(this._doc, "/MaterialDocumentItem", {
        filters: aF,
        urlParameters: {
          "$top":    oOpts.top || "2000",
          "$orderby":"PostingDate desc",
          "$select": [
            "MaterialDocument","MaterialDocumentItem",
            "Material","Plant","StorageLocation",
            "GoodsMovementType","PostingDate",
            "QuantityInBaseUnit","BaseUnit",
            "GoodsMovementRefDocType"
          ].join(",")
        }
      });
    },

    /**
     * Fetch goods receipt history (for open PO cross-reference).
     */
    getReceiptHistory: function (oOpts) {
      oOpts = oOpts || {};
      var oFrom = oOpts.dateFrom || this._monthsAgo(12);
      var aF = [
        new Filter("PostingDate", FilterOperator.GE, oFrom),
        new Filter({
          filters: [
            new Filter("GoodsMovementType", FilterOperator.EQ, "101"),
            new Filter("GoodsMovementType", FilterOperator.EQ, "501"),
            new Filter("GoodsMovementType", FilterOperator.EQ, "561")
          ],
          and: false
        })
      ];
      if (oOpts.plant) { aF.push(new Filter("Plant", FilterOperator.EQ, oOpts.plant)); }

      return this._read(this._doc, "/MaterialDocumentItem", {
        filters: aF,
        urlParameters: {
          "$top":    "1000",
          "$orderby":"PostingDate desc",
          "$select": [
            "Material","Plant","GoodsMovementType",
            "PostingDate","QuantityInBaseUnit","BaseUnit"
          ].join(",")
        }
      });
    },

    // ═══════════════════════════════════════════════════════════════════════
    // OPEN INBOUND POs PER MATERIAL  (reuses procurement model)
    // Used for projected days-of-cover calculation
    // ═══════════════════════════════════════════════════════════════════════

    /**
     * Returns open inbound PO items grouped by material —
     * used to compute projected stock after open receipts.
     */
    getOpenInboundByMaterial: function (oOpts) {
      oOpts = oOpts || {};
      var aF = [
        new Filter("PurchaseOrderStatus", FilterOperator.NE, "C")
      ];
      if (oOpts.plant) {
        aF.push(new Filter("Plant", FilterOperator.EQ, oOpts.plant));
      }
      return this._read(this._proc, "/PurchaseOrderItems", {
        filters: aF,
        urlParameters: {
          "$top":    "1000",
          "$select": [
            "PurchaseOrder","PurchaseOrderItem",
            "Material","Plant",
            "OrderQuantity","PurchaseOrderQuantityUnit",
            "ScheduleLineDeliveryDate","PurchaseOrderStatus"
          ].join(",")
        }
      });
    },

    // ═══════════════════════════════════════════════════════════════════════
    // ANALYTICS ENGINE  (all client-side computation from raw OData results)
    // ═══════════════════════════════════════════════════════════════════════

    /**
     * Main entry point: run the full inventory analytics pipeline.
     * Fires three parallel OData calls and computes all derived metrics.
     *
     * @param {object} [oOpts]
     * @param {string} [oOpts.plant]
     * @param {number} [oOpts.minDaysOfCoverAlert=30]  Alert threshold (days)
     * @param {number} [oOpts.consumptionWindowDays=90] Window for avg consumption
     * @returns {Promise<object>} Full analytics result set
     */
    loadInventoryAnalytics: function (oOpts) {
      var that = this;
      oOpts = oOpts || {};
      var nMinCover = oOpts.minDaysOfCoverAlert || 30;
      var nWindow   = oOpts.consumptionWindowDays || 90;

      var oWindowStart = this._daysAgo(nWindow);
      var oYearStart   = this._monthsAgo(12);

      return Promise.all([
        this.getCurrentStock(oOpts),                                    // [0] live stock
        //this.getMRPData(oOpts),                                         // [1] reorder points
        //this.getMovementHistory({ dateFrom: oYearStart, plant: oOpts.plant }),  // [2] 12-month moves
        //this.getOpenInboundByMaterial(oOpts)                            // [3] open inbound POs
      ]).then(function (aR) {
        return that._computeAnalytics(
          aR[0].results || [],
          //aR[1].results || [],
          //aR[2].results || [],
          //aR[3].results || [],
          nMinCover,
          oWindowStart
        );
      });
    },

    /**
     * Compute all derived inventory metrics from raw OData results.
     * @private
     */
    _computeAnalytics: function (aStock, aMRP, aMoves, aOpenPOs,
                                  nMinCover, oWindowStart) {
      var that = this;

      // ── Index MRP data by material+plant ──────────────────────────────
      // var oMRP = {};
      // aMRP.forEach(function (m) {
      //   oMRP[m.Material + "_" + m.Plant] = m;
      // });

      // ── Index open inbound POs by material+plant ───────────────────────
      // var oInbound = {};
      // aOpenPOs.forEach(function (p) {
      //   var k = p.Material + "_" + p.Plant;
      //   if (!oInbound[k]) { oInbound[k] = 0; }
      //   oInbound[k] += parseFloat(p.OrderQuantity || 0);
      // });

      // ── Aggregate stock by material+plant (sum across storage locations) ─
      var oStockMap = {};
      aStock.forEach(function (s) {
        var k = s.Material + "_" + s.Plant;
        if (!oStockMap[k]) {
          oStockMap[k] = {
            material:         s.Material,
            plant:            s.Plant,
            baseUnit:         s.MaterialBaseUnit || "EA",
            unrestricted:     0,
            blocked:          0,
            qualityInsp:      0,
            inTransit:        0,
            restrictedUse:    0,
            issuedForProd:    0,
            storageLocations: []
          };
        }
        var o = oStockMap[k];
        o.unrestricted  += parseFloat(s.MatlWrhsStkQtyInMatlBaseUnit    || 0);
        o.blocked       += parseFloat(s.BlockedStockQuantity            || 0);
        o.qualityInsp   += parseFloat(s.QualityInspectionStockQuantity  || 0);
        o.inTransit     += parseFloat(s.StockInTransitQuantity          || 0);
        o.restrictedUse += parseFloat(s.RestrictedUseStockQuantity      || 0);
        o.issuedForProd += parseFloat(s.IssuedForProductionQuantity     || 0);
        if (s.StorageLocation) { o.storageLocations.push(s.StorageLocation); }
      });

      // ── Compute consumption metrics from movement history ─────────────
      var oConsumption = {};
      var now = new Date();

      // aMoves.forEach(function (mv) {
      //   var k   = mv.Material + "_" + mv.Plant;
      //   var oD  = mv.PostingDate instanceof Date ? mv.PostingDate : new Date(mv.PostingDate);
      //   var qty = Math.abs(parseFloat(mv.QuantityInBaseUnit || 0));

      //   if (!oConsumption[k]) {
      //     oConsumption[k] = { history: [], window90: [], window30: [] };
      //   }
      //   oConsumption[k].history.push({ date: oD, qty: qty });

      //   var nDaysAgo = (now - oD) / 86400000;
      //   if (nDaysAgo <= 90) { oConsumption[k].window90.push(qty); }
      //   if (nDaysAgo <= 30) { oConsumption[k].window30.push(qty); }
      // });

      // ── Build the per-material analytics record ────────────────────────
      var aResults = [];
      var aAtRisk  = [];
      var aOutOfStock = [];
      var fTotalStockValue = 0;

      Object.keys(oStockMap).forEach(function (k) {
        var oS  = oStockMap[k];
        // var oM  = oMRP[k] || {};
        // var oC  = oConsumption[k] || { history: [], window90: [], window30: [] };
        // var nInbound = oInbound[k] || 0;

        // Consumption metrics
        var fAvgDaily90  = oC.window90.length
          ? that._sum(oC.window90) / 90 : 0;
        var fAvgDaily30  = oC.window30.length
          ? that._sum(oC.window30) / 30 : 0;
        var fAvgDaily12m = oC.history.length
          ? that._sum(oC.history.map(function(h){ return h.qty; })) / 365 : 0;

        // Use 90-day window as primary; fall back to 12-month
        var fPrimary = fAvgDaily90 || fAvgDaily12m || 0;

        // Days of cover
        var fDOC        = fPrimary > 0 ? Math.round(oS.unrestricted / fPrimary) : null;
        var fProjected  = fPrimary > 0
          ? Math.round((oS.unrestricted + nInbound) / fPrimary) : null;

        // Variance / std dev from 90-day window
        var fStdDev = that._stdDev(oC.window90);

        // Reorder point comparison
        var fReorder = parseFloat(oM.ReorderThresholdQuantity || 0);
        var fSafety  = parseFloat(oM.SafetyStockQuantity || 0);
        var bBelowReorder = fReorder > 0 && oS.unrestricted < fReorder;
        var bBelowSafety  = fSafety  > 0 && oS.unrestricted < fSafety;
        var bAtRisk       = (fDOC !== null && fDOC < nMinCover) || bBelowReorder;
        var bCritical     = (fDOC !== null && fDOC < 14) || oS.unrestricted <= 0;

        // Stock status state (for ObjectStatus binding)
        var sStockState = bCritical   ? "Error"
                        : bAtRisk     ? "Warning"
                        : bBelowSafety? "Warning" : "Success";

        // Monthly consumption trend from history (last 12 months by month)
        var oTrend = that._buildMonthlyTrend(oC.history);

        var oRecord = {
          // Identity
          key:              k,
          material:         oS.material,
          plant:            oS.plant,
          baseUnit:         oS.baseUnit,
          storageLocations: (oS.storageLocations || []).join(", "),

          // Current stock
          unrestricted:     Math.round(oS.unrestricted * 10) / 10,
          blocked:          Math.round(oS.blocked      * 10) / 10,
          qualityInsp:      Math.round(oS.qualityInsp  * 10) / 10,
          inTransit:        Math.round(oS.inTransit    * 10) / 10,
          issuedForProd:    Math.round(oS.issuedForProd* 10) / 10,
          openInbound:      Math.round(nInbound        * 10) / 10,

          // MRP
          reorderPoint:     fReorder,
          safetyStock:      fSafety,
          leadTimeDays:     parseFloat(oM.PlannedDeliveryDurationInDays || 0),

          // Consumption
          avgDaily30:       Math.round(fAvgDaily30  * 100) / 100,
          avgDaily90:       Math.round(fAvgDaily90  * 100) / 100,
          avgDaily12m:      Math.round(fAvgDaily12m * 100) / 100,
          stdDevQty:        Math.round(fStdDev      * 100) / 100,
          consumptionCount: oC.history.length,

          // Cover
          daysOfCover:      fDOC,
          projectedCover:   fProjected,
          daysOfCoverTxt:   fDOC !== null ? fDOC + "d" : "N/A",
          projectedCoverTxt:fProjected !== null ? fProjected + "d" : "N/A",

          // Status
          stockState:       sStockState,
          belowReorder:     bBelowReorder,
          belowSafety:      bBelowSafety,
          atRisk:           bAtRisk,
          critical:         bCritical,
          stockStatusText:  bCritical   ? (oS.unrestricted <= 0 ? "Out of Stock" : "Critical")
                          : bAtRisk     ? "At Risk"
                          : bBelowSafety? "Below Safety"
                          : "Healthy",

          // Trend data (for microchart binding)
          monthlyTrend:     oTrend,

          // Display helpers
          unrestrictedFmt:  that._fmt(oS.unrestricted) + " " + oS.baseUnit,
          blockedFmt:       that._fmt(oS.blocked)      + " " + oS.baseUnit,
          inTransitFmt:     that._fmt(oS.inTransit)    + " " + oS.baseUnit
        };

        aResults.push(oRecord);
        if (bCritical)     { aOutOfStock.push(oRecord); }
        else if (bAtRisk)  { aAtRisk.push(oRecord); }
      });

      // Sort: critical first, then at-risk, then by ascending days of cover
      aResults.sort(function (a, b) {
        if (a.critical !== b.critical) { return a.critical ? -1 : 1; }
        if (a.atRisk   !== b.atRisk)   { return a.atRisk   ? -1 : 1; }
        var dA = a.daysOfCover === null ? 9999 : a.daysOfCover;
        var dB = b.daysOfCover === null ? 9999 : b.daysOfCover;
        return dA - dB;
      });

      // ── Monthly aggregate trend (portfolio-level) ─────────────────────
      var oPortfolioTrend = this._buildPortfolioTrend(aMoves);

      return {
        materials:       aResults,
        atRisk:          aAtRisk,
        outOfStock:      aOutOfStock,
        summary: {
          totalMaterials:    aResults.length,
          critical:          aOutOfStock.length,
          atRisk:            aAtRisk.length,
          healthy:           aResults.length - aOutOfStock.length - aAtRisk.length,
          totalUnrestricted: this._sum(aResults.map(function(r){ return r.unrestricted; })),
          totalInTransit:    this._sum(aResults.map(function(r){ return r.inTransit;    })),
          avgDaysOfCover:    this._avgDOC(aResults),
          portfolioTrend:    oPortfolioTrend
        }
      };
    },

    // ═══════════════════════════════════════════════════════════════════════
    // HELPERS
    // ═══════════════════════════════════════════════════════════════════════

    /** Build 12-month monthly consumption trend array for a single material. */
    _buildMonthlyTrend: function (aHistory) {
      var oNow   = new Date();
      var aBuckets = [];
      for (var i = 11; i >= 0; i--) {
        var oD = new Date(oNow.getFullYear(), oNow.getMonth() - i, 1);
        aBuckets.push({
          month:  (oD.getMonth() + 1) + "/" + oD.getFullYear(),
          label:  this._monthLabel(oD),
          qty:    0
        });
      }
      aHistory.forEach(function (h) {
        var oD = h.date instanceof Date ? h.date : new Date(h.date);
        var oNow2 = new Date();
        var nMthsAgo = (oNow2.getFullYear() - oD.getFullYear()) * 12
                     + (oNow2.getMonth()    - oD.getMonth());
        if (nMthsAgo >= 0 && nMthsAgo < 12) {
          aBuckets[11 - nMthsAgo].qty += h.qty;
        }
      });
      return aBuckets;
    },

    /** Build portfolio-level 12-month consumption trend. */
    _buildPortfolioTrend: function (aMoves) {
      var oFake = {};
      aMoves.forEach(function (mv) {
        var oD = mv.PostingDate instanceof Date ? mv.PostingDate : new Date(mv.PostingDate);
        var k  = oD.getFullYear() + "-" + String(oD.getMonth() + 1).padStart(2, "0");
        oFake[k] = (oFake[k] || 0) + Math.abs(parseFloat(mv.QuantityInBaseUnit || 0));
      });
      var oNow = new Date();
      return Array.from({ length: 12 }, function (_, i) {
        var oD = new Date(oNow.getFullYear(), oNow.getMonth() - (11 - i), 1);
        var k  = oD.getFullYear() + "-" + String(oD.getMonth() + 1).padStart(2, "0");
        return { month: k, label: this._monthLabel(oD), qty: Math.round(oFake[k] || 0) };
      }, this);
    },

    _monthLabel: function (oD) {
      var aM = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
      return aM[oD.getMonth()] + " " + String(oD.getFullYear()).slice(2);
    },

    _sum: function (a) {
      return a.reduce(function (s, v) { return s + (parseFloat(v) || 0); }, 0);
    },

    _stdDev: function (a) {
      if (!a.length) { return 0; }
      var fMean = this._sum(a) / a.length;
      var fVar  = a.reduce(function (s, v) { return s + Math.pow(v - fMean, 2); }, 0) / a.length;
      return Math.sqrt(fVar);
    },

    _avgDOC: function (aRecs) {
      var aValid = aRecs.filter(function (r) { return r.daysOfCover !== null; });
      if (!aValid.length) { return null; }
      return Math.round(this._sum(aValid.map(function (r) { return r.daysOfCover; })) / aValid.length);
    },

    _fmt: function (n) {
      if (isNaN(n)) { return "—"; }
      return parseFloat(n).toLocaleString(undefined, { maximumFractionDigits: 1 });
    },

    _daysAgo: function (n) {
      var d = new Date();
      d.setDate(d.getDate() - n);
      return d;
    },

    _monthsAgo: function (n) {
      var d = new Date();
      d.setMonth(d.getMonth() - n);
      d.setDate(1);
      return d;
    },

    /** Promisified oModel.read() — same pattern as ODataService */
    _read: function (oModel, sPath, oOpts) {
      return new Promise(function (resolve, reject) {
        oModel.read(sPath, {
          filters:       oOpts.filters       || [],
          sorters:       oOpts.sorters        || [],
          urlParameters: oOpts.urlParameters || {},
          success: function (oData) { resolve(oData); },
          error:   function (oErr)  {
            var sMsg = "OData error on " + sPath;
            try { sMsg = JSON.parse(oErr.responseText).error.message.value; } catch (e) {}
            reject(new Error(sMsg));
          }
        });
      });
    }
  });
});
