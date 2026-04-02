sap.ui.define([
  "./BaseController",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator"
], function (BaseController, Filter, FilterOperator) {
  "use strict";

  return BaseController.extend("com.company.ceodashboard.controller.Sales", {

    onInit: function () {
      this.getRouter().getRoute("sales").attachPatternMatched(this._load, this);
    },

    _load: function () {
      var that  = this;
      var oUI   = this.getUIModel();
      var oSvc  = this.getODataService();

      this.setBusy(true);

      var oNow   = new Date();
      var oStart = new Date(oNow.getFullYear(), oNow.getMonth(), 1);

      Promise.all([
        oSvc.getSalesKPIs(oStart, oNow),
        oSvc.getBillingDocuments({ dateFrom: oStart, dateTo: oNow, type: "F2", top: "500" }),
        oSvc.getBillingDocuments({ dateFrom: oStart, dateTo: oNow, type: "G2", top: "100" })
      ]).then(function (aR) {

        var nOpen    = aR[0][0].__count || 0;
        var nBlocked = aR[0][1].__count || 0;
        var aBills   = aR[1].results || [];
        var aReturns = aR[2].results || [];
        var sCur     = (aBills[0] || {}).TransactionCurrency || "USD";

        var fRev = aBills.reduce(function (s, b) { return s + parseFloat(b.TotalNetAmount || 0); }, 0);
        var nAvg = aBills.length ? fRev / aBills.length : 0;
        var fRet = aReturns.reduce(function (s, b) { return s + parseFloat(b.TotalNetAmount || 0); }, 0);

        oUI.setProperty("/data/kpis/openOrders",    String(nOpen));
        oUI.setProperty("/data/kpis/blockedOrders", String(nBlocked));
        oUI.setProperty("/data/kpis/revenue",       oSvc.fmtAmount(fRev, sCur));
        oUI.setProperty("/data/kpis/avgOrderValue", oSvc.fmtAmount(nAvg, sCur));
        oUI.setProperty("/data/kpis/orderReturns",  String(aReturns.length));

        // Revenue by customer (top 10)
        var oCust = {};
        aBills.forEach(function (b) {
          var k = b.SoldToParty || "Unknown";
          if (!oCust[k]) { oCust[k] = { id: k, name: b.SoldToPartyName || k, rev: 0, orders: 0 }; }
          oCust[k].rev    += parseFloat(b.TotalNetAmount || 0);
          oCust[k].orders++;
        });
        var aTop = Object.values(oCust).sort(function (a, b) { return b.rev - a.rev; }).slice(0, 10)
          .map(function (c) {
            return {
              name:     c.name,
              id:       c.id,
              revenue:  oSvc.fmtAmount(c.rev, sCur),
              orders:   String(c.orders),
              rawValue: c.rev,
              currency: sCur
            };
          });
        oUI.setProperty("/topCustomers", aTop);

        that.setLastRefresh();

        if (nBlocked > 0) {
          that.pushAlerts([that.buildAlert("Medium", "SD",
            nBlocked + " Blocked Sales Orders",
            "Blocked orders may delay customer deliveries. Check credit limits.",
            "Sales")]);
        }
        if (fRet > fRev * 0.05) {
          that.pushAlerts([that.buildAlert("Medium", "SD",
            "Returns Exceed 5% of MTD Revenue",
            "Credit memos total " + oSvc.fmtAmount(fRet, sCur) + " vs revenue " + oSvc.fmtAmount(fRev, sCur),
            "Sales")]);
        }
      })
      .catch(function (e) { that.handleError(e, "Sales"); })
      .finally(function () { that.setBusy(false); });
    },

    onSOFilterSelect: function (oEvent) {
      var sKey     = oEvent.getParameter("item").getKey();
      var oBinding = this.byId("tableSalesOrders") &&
                     this.byId("tableSalesOrders").getBinding("items");
      if (!oBinding) { return; }
      var aF = [];
      if (sKey === "BLOCKED") {
        aF.push(new Filter("DeliveryBlockReason", FilterOperator.NE, ""));
      }
      if (sKey === "OPEN") {
        aF.push(new Filter("OverallSDProcessStatus", FilterOperator.NE, "C"));
      }
      oBinding.filter(aF);
    },

    onSOSearch: function (oEvent) {
      var sQ       = oEvent.getParameter("query") || oEvent.getParameter("newValue") || "";
      var oBinding = this.byId("tableSalesOrders") &&
                     this.byId("tableSalesOrders").getBinding("items");
      if (!oBinding) { return; }
      if (!sQ) { oBinding.filter([]); return; }
      oBinding.filter([new Filter({
        filters: [
          new Filter("SalesOrder",      FilterOperator.Contains, sQ),
          new Filter("SoldToParty", FilterOperator.Contains, sQ)
        ],
        and: false
      })]);
    }
  });
});
