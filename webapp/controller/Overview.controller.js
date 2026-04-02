sap.ui.define([
  "./BaseController",
   "../service/FinancialsService",
], function (BaseController,FinancialsService) {
  "use strict";

  return BaseController.extend("com.company.ceodashboard.controller.Overview", {

    onInit: function () {
      this.getRouter().getRoute("overview").attachPatternMatched(this._load, this);
    },

    _load: function () {
      var that   = this;
      var oUI    = this.getUIModel();
      var oSvc   = this.getODataService();
      var oTrack = this.getTrackCargoService();

      this.setBusy(true);
      oUI.setProperty("/alerts", []);

      var oNow    = new Date();
      var oStart  = new Date(oNow.getFullYear(), oNow.getMonth(), 1);

      Promise.all([
        oSvc.getProcurementKPIs(oNow.getFullYear().toString()),  // [0] open, overdue, blocked
        oSvc.getPurchaseOrders({ top: "200" }),                  // [1] full PO list
        oSvc.getSalesKPIs(oStart, oNow),                         // [2] openSO, blockedSO
        oSvc.getBillingDocuments({ dateFrom: oStart, dateTo: oNow, type: "F2", top: "500" }), // [3] invoices
        oSvc.getSuppliers({ top: "500" })                    // [4] all suppliers
        // oTrack.getCombinedOverview()                             // [5] logistics overview
      ]).then(function (aR) {
        //console.log(aR);

        //── Procurement KPIs ──
        var nOpenPOs    = aR[0][0] ? (aR[0][0] || 0) : 0;
        var nOverduePOs = aR[0][1] ? (aR[0][1] || 0) : 0;
        var nBlockedPOs = aR[0][2] ? (aR[0][2] || 0) : 0;

        var aPOs   = (aR[1].results || []);
        var fSpend = aPOs.reduce(function (s, p) { return s + parseFloat(p.NetPurchaseOrderAmount || 0); }, 0);
        var sCur   = (aPOs[0] || {}).DocumentCurrency || "USD";

        // Spend by material group (placeholder — real app uses /PurchaseOrderItems)
        var oSpend = {};
        aPOs.forEach(function (p) {
          var k = p.PurchasingGroup || "General";
          oSpend[k] = (oSpend[k] || 0) + parseFloat(p.NetPurchaseOrderAmount || 0);
        });

        // ── Sales KPIs ──
        var nOpenSO    = aR[2][0] ? (aR[2][0].__count || 0) : 0;
        var nBlockedSO = aR[2][1] ? (aR[2][1].__count || 0) : 0;

        // ── Revenue from billing docs ──
        var aBills = aR[3].results || [];
        var fRev   = aBills.reduce(function (s, b) { return s + parseFloat(b.TotalNetAmount || 0); }, 0);
        var nAvgOV = aBills.length ? fRev / aBills.length : 0;

        // Revenue by Sales Org (for microchart)
        var oRevOrg = {};
        aBills.forEach(function (b) {
          var k = b.SalesOrganization || "Default";
          oRevOrg[k] = (oRevOrg[k] || 0) + parseFloat(b.TotalNetAmount || 0);
        });
        var aSalesByOrg = Object.keys(oRevOrg).map(function (k) {
          return { org: k, value: Math.round(oRevOrg[k] / 1000) };
        }).sort(function (a, b) { return b.value - a.value; }).slice(0, 6);

        // ── Suppliers ──
        var aSupp    = aR[4].results || [];
        var nActSup  = aSupp.filter(function (s) { return !s.PostingIsBlocked && !s.PurchasingIsBlocked; }).length;
        var nAtRisk  = aSupp.filter(function (s) { return s.PostingIsBlocked || s.PurchasingIsBlocked; }).length;

        // ── Logistics ──
        // var oLog = aR[5] || {};
        // var nLog = oLog.totalShipments || 0;
        // var nDel = oLog.delayed || 0;
        // var fOTR = nLog ? Math.round(((nLog - nDel) / nLog) * 100) : 100;

        // ── Update UI Model ──
        var oKPI = {
          openPOs:         String(nOpenPOs),
          overduePOs:      String(nOverduePOs),
          blockedPOs:      String(nBlockedPOs),
          totalPOValue:    oSvc.fmtAmount(fSpend, sCur),
          openOrders:      String(nOpenSO),
          blockedOrders:   String(nBlockedSO),
          revenue:         oSvc.fmtAmount(fRev, sBillCur(aBills)),
          avgOrderValue:   oSvc.fmtAmount(nAvgOV, sBillCur(aBills)),
          activeSuppliers: String(nActSup),
          atRiskSuppliers: String(nAtRisk)
          // totalShipments:  String(nLog),
          // delayedShipments:String(nDel)
          // logisticsOTR:    fOTR + "%",
          // logisticsOTRState: fOTR >= 90 ? "Good" : fOTR >= 75 ? "Critical" : "Error"
        };
        oUI.setProperty("/data/kpis", oKPI);
        oUI.setProperty("/data/salesByOrg", aSalesByOrg);

        // ── Alerts ──
        var aAlerts = [];
        if (nBlockedPOs > 0) {
          aAlerts.push(that.buildAlert("High", "MM-PUR",
            nBlockedPOs + " Purchase Orders Blocked",
            "Blocked POs require immediate release — total spend at risk: " + oSvc.fmtAmount(fSpend * 0.05, sCur),
            "Procurement"));
        }
        if (nOverduePOs > 0) {
          aAlerts.push(that.buildAlert("High", "MM-PUR",
            nOverduePOs + " PO Items Past Delivery Date",
            "Overdue items detected across " + nOpenPOs + " open POs. Review supplier performance.",
            "Procurement"));
        }
        if (nBlockedSO > 0) {
          aAlerts.push(that.buildAlert("Medium", "SD",
            nBlockedSO + " Sales Orders Blocked",
            "Blocked sales orders risk customer delivery delays and revenue recognition issues.",
            "Sales"));
        }
        // if (fOTR < 90 && nLog > 0) {
        //   aAlerts.push(that.buildAlert("Medium", "Logistics",
        //     "On-Time Rate " + fOTR + "% — Below 90% SLA",
        //     nDel + " of " + nLog + " shipments are delayed. Review TrackCargo analytics.",
        //     "Logistics"));
        // }
        that.pushAlerts(aAlerts);
        that.setLastRefresh();

      }).catch(function (e) {
        that.handleError(e, "Overview");
      }).finally(function () {
        that.setBusy(false);
      });
       that._loadFinancialsKPIs();
    },
   _loadFinancialsKPIs: function () {
      var that = this;
      var oUI  = this.getUIModel();

      var oFinSvc;
      try {
        oFinSvc = new FinancialsService(this.getOwnerComponent());
      } catch (e) {
        return; // acctgdoc model not yet registered — skip gracefully
      }

      oFinSvc.loadFinancialsKPIs()
        .then(function (oResult) {
          var oAP = oResult.ap || {};
          var oAR = oResult.ar || {};
          oUI.setProperty("/data/kpis/totalPayables",      oAP.totalPayablesFmt      || "—");
          oUI.setProperty("/data/kpis/overduePayables",    oAP.overduePayablesFmt    || "—");
          oUI.setProperty("/data/kpis/totalReceivables",   oAR.totalReceivablesFmt   || "—");
          oUI.setProperty("/data/kpis/overdueReceivables", oAR.overdueReceivablesFmt || "—");
          oUI.setProperty("/data/kpis/highDunningItems",   String(oAR.highDunningItems || 0));
        })
        .catch(function (e) {
          // Non-fatal — AP/AR tiles stay at "—" if API_OPLACCTGDOC_SRV not yet activated
          jQuery.sap.log.warning("[Overview] AP/AR KPIs not available: " + e.message);
        });
    }
  });

  function sBillCur(aBills) {
    return (aBills[0] || {}).TransactionCurrency || "USD";
  }
});
