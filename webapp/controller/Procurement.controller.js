sap.ui.define([
  "./BaseController",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/ui/model/Sorter",
  "sap/m/MessageBox"
], function (BaseController, Filter, FilterOperator, Sorter, MessageBox) {
  "use strict";

  return BaseController.extend("com.company.ceodashboard.controller.Procurement", {

    onInit: function () {
      this.getRouter().getRoute("procurement").attachPatternMatched(this._load, this);
    },

    _load: function () {
      var that = this;
      var oUI = this.getUIModel();
      var oSvc = this.getODataService();

      this.setBusy(true);

      // Tables bind directly to the OData model for server-side paging/filter
      // We only load KPI counts here
      oSvc.getProcurementKPIs(new Date().getFullYear().toString())
        .then(function (aR) {
          var nOpen = aR[0] || 0;
          var nOverdue = aR[1]|| 0;
          var nBlocked = aR[2]|| 0;

          oUI.setProperty("/data/kpis/openPOs", String(nOpen));
          oUI.setProperty("/data/kpis/closedPOs", String(nOverdue));
          oUI.setProperty("/data/kpis/blockedPOs", String(nBlocked));

          that.setLastRefresh();

          if (nBlocked > 0) {
            that.pushAlerts([that.buildAlert("High", "MM-PUR",
              nBlocked + " Blocked Purchase Orders Require Release",
              "Open blocked POs detected. Navigate to ME29N / ME28 to release.",
              "Procurement")]);
          }
        })
        .catch(function (e) { that.handleError(e, "Procurement"); })
        .finally(function () { that.setBusy(false); });
    },

    // ── PO Table filter (segmented button) ────────────────
    onPOFilterSelect: function (oEvent) {
      var sKey = oEvent.getParameter("item").getKey();
      var oTable = this.byId("tablePurchaseOrders");
      if (!oTable) { return; }
      var oBinding = oTable.getBinding("items");
      if (!oBinding) { return; }

      var aFilters = [];
      if (sKey === "OPEN") { aFilters.push(new Filter("IsCompletelyDelivered", FilterOperator.EQ, false)); }
      if (sKey === "BLOCKED") { aFilters.push(new Filter("PurgItemIsBlockedForDelivery", FilterOperator.EQ, true)); }
      if (sKey === "CLOSED") { aFilters.push(new Filter("IsCompletelyDelivered", FilterOperator.EQ, true)); }
      oBinding.filter(aFilters);
    },

    // ── PO Table search ───────────────────────────────────
    onPOSearch: function (oEvent) {
      var sQ = oEvent.getParameter("query") || oEvent.getParameter("newValue") || "";
      var oTable = this.byId("tablePurchaseOrders");
      if (!oTable) { return; }
      var oBinding = oTable.getBinding("items");
      if (!oBinding) { return; }

      if (!sQ) { oBinding.filter([]); return; }
      oBinding.filter([new Filter({
        filters: [
          new Filter("PurchaseOrder", FilterOperator.Contains, sQ),
          new Filter("Material", FilterOperator.Contains, sQ)
        ],
        and: false
      })]);
    },

    // ── Excel export ──────────────────────────────────────
    onExportPO: function () {
      sap.ui.require(["sap/ui/export/Spreadsheet"], function (Spreadsheet) {
        var oTable = this.byId("tablePurchaseOrders");
        if (!oTable) { return; }
        var oBinding = oTable.getBinding("items");
        if (!oBinding) { return; }

        var oSheet = new Spreadsheet({
          workbook: {
            columns: [
              { label: "PO Number", property: "PurchaseOrder", type: "String" },
              { label: "Material", property: "Material", type: "String" },
              { label: "Net Amount", property: "NetAmount", type: "Number" },
              { label: "Currency", property: "DocumentCurrency", type: "String" },
              {
                label: "Status", property: "IsCompletelyDelivered", type: "String", formatter: function (value) {
                  return value ? "Closed" : "Open";
                }
              }
            ]
          },
          dataSource: { type: "OData", dataUrl: oBinding.getDownloadUrl() },
          fileName: "PurchaseOrders_" + new Date().toISOString().slice(0, 10) + ".xlsx"
        });
        oSheet.build().then(function () { oSheet.destroy(); });
      }.bind(this));
    },

    // ── Row press ─────────────────────────────────────────
    onPOPress: function (oEvent) {
      var oCtx = oEvent.getParameter("listItem").getBindingContext("procurement");
      var oItem = oCtx.getObject();
      sap.m.MessageBox.information(
        "PO " + oItem.PurchaseOrder + "\n" +
        "Material: " + (oItem.Material) + "\n" +
        "Value: " + oItem.NetAmount + " " + oItem.DocumentCurrency + "\n" +
        "Status: " + (oItem.IsCompletelyDelivered?'Closed':'Open'),
        { title: "Purchase Order Detail" }
      );
    }
  });
});
