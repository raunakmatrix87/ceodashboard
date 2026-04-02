sap.ui.define([
  "./BaseController",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator"
], function (BaseController, Filter, FilterOperator) {
  "use strict";

  return BaseController.extend("com.company.ceodashboard.controller.Suppliers", {

    onInit: function () {
      this.getRouter().getRoute("suppliers").attachPatternMatched(this._load, this);
    },

    _load: function () {
      var that = this;
      var oUI  = this.getUIModel();
      var oSvc = this.getODataService();
      this.setBusy(true);

      Promise.all([
        oSvc.getSuppliers({ top: "500" }),
        oSvc.getSuppliers({ isBlocked: true, top: "100" })
      ]).then(function (aR) {
        var aAll     = aR[0].results || [];
        var aBlocked = aR[1].results || [];
        var nActive  = aAll.filter(function (s) { return !s.IsBlockedForPosting; }).length;

        oUI.setProperty("/data/kpis/activeSuppliers", String(nActive));
        oUI.setProperty("/data/kpis/atRiskSuppliers", String(aBlocked.length));

        // Country breakdown
        // var oCtry = {};
        // aAll.forEach(function (s) {
        //   var c = s.Country || "XX";
        //   oCtry[c] = (oCtry[c] || 0) + 1;
        // });
        // var aCtry = Object.keys(oCtry)
        //   .map(function (k) { return { country: k, count: oCtry[k] }; })
        //   .sort(function (a, b) { return b.count - a.count; }).slice(0, 8);
        // oUI.setProperty("/suppliersByCountry", aCtry);

        that.setLastRefresh();

        if (aBlocked.length > 0) {
          that.pushAlerts([that.buildAlert("High", "MM-BP",
            aBlocked.length + " Suppliers Blocked for Posting",
            "Blocked suppliers: " + aBlocked.slice(0,3).map(function (s) {
              return s.SupplierName || s.Supplier;
            }).join(", ") + (aBlocked.length > 3 ? " +" + (aBlocked.length - 3) + " more" : ""),
            "Suppliers")]);
        }
      })
      .catch(function (e) { that.handleError(e, "Suppliers"); })
      .finally(function () { that.setBusy(false); });
    },

    onSupplierSearch: function (oEvent) {
      var sQ       = oEvent.getParameter("query") || oEvent.getParameter("newValue") || "";
      var oBinding = this.byId("tableSuppliers") &&
                     this.byId("tableSuppliers").getBinding("items");
      if (!oBinding) { return; }
      if (!sQ) { oBinding.filter([]); return; }
      oBinding.filter([new Filter({
        filters: [
          new Filter("Supplier",     FilterOperator.Contains, sQ),
          new Filter("SupplierName", FilterOperator.Contains, sQ)
          // new Filter("Country",      FilterOperator.Contains, sQ)
        ],
        and: false
      })]);
    },

    onBlockedOnly: function (oEvent) {
      var bOn      = oEvent.getParameter("state");
      var oBinding = this.byId("tableSuppliers") &&
                     this.byId("tableSuppliers").getBinding("items");
      if (!oBinding) { return; }
      oBinding.filter(bOn
        ? [new Filter("PostingIsBlocked", FilterOperator.EQ, true)]
        : []);
    }
  });
});
