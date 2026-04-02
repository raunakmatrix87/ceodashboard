sap.ui.define([
  "./BaseController",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator"
], function (BaseController, Filter, FilterOperator) {
  "use strict";

  return BaseController.extend("com.company.ceodashboard.controller.Alerts", {

    onInit: function () {
      this.getRouter().getRoute("alerts").attachPatternMatched(this._load, this);
    },

    _load: function () {
      var that = this;
      var oUI = this.getUIModel();
      var oSvc = this.getODataService();
      this.setBusy(true);

      var oNow = new Date();
      var oStart = new Date(oNow.getFullYear(), oNow.getMonth(), 1);
      var sToday = oNow.toISOString().slice(0, 10) + "T00:00:00";
      var sFrom = oStart.toISOString().slice(0, 10) + "T00:00:00";

      Promise.all([
        // 1. Overdue PO Items
        oSvc._readCount(oSvc._proc, "/PurchaseOrderItem", "IsCompletelyDelivered eq false"),
        // 2. Blocked POs
        oSvc.getBlockedPOItems(5),
        // 3. Blocked Sales Orders
        oSvc._read(oSvc._sales, "/A_SalesOrder", {
          urlParameters: {
            "$inlinecount": "allpages", "$top": "5",
            "$filter": "DeliveryBlockReason ne '' and SalesOrderDate ge datetime'" + sFrom + "'",
            "$select": "SalesOrder,SoldToParty,TotalNetAmount,TransactionCurrency,DeliveryBlockReason"
          }
        }),
        // 4. MTD sales for OTD calculation
        oSvc._read(oSvc._sales, "/A_SalesOrder", {
          urlParameters: {
            "$inlinecount": "allpages", "$top": "0",
            "$filter": "SalesOrderDate ge datetime'" + sFrom + "'"
          }
        }),
        oSvc._read(oSvc._sales, "/A_SalesOrder", {
          urlParameters: {
            "$inlinecount": "allpages", "$top": "0",
            "$filter": "SalesOrderDate ge datetime'" + sFrom + "' and OverallDeliveryStatus eq 'C'"
          }
        }),
        // 5. Blocked Suppliers
        oSvc._read(oSvc._bp, "/A_Supplier", {
          urlParameters: {
            "$inlinecount": "allpages", "$top": "5",
            "$filter": "PostingIsBlocked eq true",
            "$select": "Supplier,SupplierName"
          }
        }),
        // 6. Credit Memos (returns)
        oSvc._read(oSvc._billing, "/A_BillingDocument", {
          urlParameters: {
            "$inlinecount": "allpages", "$top": "0",
            "$filter": "BillingDocumentType eq 'G2' and BillingDocumentDate ge datetime'" + sFrom + "'"
          }
        })
      ]).then(function (aR) {
        var nOverdue = parseInt(aR[0] || 0);
        var nBlPO = parseInt(aR[1].count || 0);
        var aBPOs = aR[1].results || [];
        var nBlSO = parseInt(aR[2].__count || 0);
        var aBSOs = aR[2].results || [];
        var nSO = parseInt(aR[3].__count || 0);
        var nDel = parseInt(aR[4].__count || 0);
        var nBlSup = parseInt(aR[5].__count || 0);
        var aBlSup = aR[5].results || [];
        var nReturns = parseInt(aR[6].__count || 0);

        var fOTD = nSO ? Math.round(nDel / nSO * 100) : 100;
        var aAlerts = [];

        if (nOverdue > 0) {
          aAlerts.push(that.buildAlert("High", "MM-PUR",
            nOverdue + " PO Items Past Delivery Date",
            "Overdue purchase order items detected. Supplier follow-up required. T-code: ME2M",
            "Procurement"));
        }
        if (nBlPO > 0) {
          var sNames = aBPOs.slice(0, 3).map(function (p) { return p.SupplierName || p.PurchaseOrder; }).join(", ");
          aAlerts.push(that.buildAlert("High", "MM-PUR",
            nBlPO + " Purchase Orders Blocked — " + sNames + (nBlPO > 3 ? " +" + (nBlPO - 3) + " more" : ""),
            "Blocked POs require manual release. Navigate to ME29N or ME28.",
            "Procurement"));
        }
        if (nBlSO > 0) {
          var sSONames = aBSOs.slice(0, 2).map(function (s) { return s.SoldToPartyName || s.SalesOrder; }).join(", ");
          aAlerts.push(that.buildAlert("High", "SD",
            nBlSO + " Sales Orders Blocked — " + sSONames,
            "Blocked sales orders risk customer delivery SLA. Check credit limits in FD32.",
            "Sales"));
        }
        if (fOTD < 90 && nSO > 0) {
          aAlerts.push(that.buildAlert("Medium", "SD-OTD",
            "On-Time Delivery " + fOTD + "% — Below 90% SLA",
            nDel + " of " + nSO + " MTD orders delivered on time. Root cause analysis required.",
            "Sales"));
        }
        if (nBlSup > 0) {
          var sSupNames = aBlSup.slice(0, 2).map(function (s) { return s.SupplierName || s.Supplier; }).join(", ");
          aAlerts.push(that.buildAlert("Medium", "MM-BP",
            nBlSup + " Suppliers Blocked — " + sSupNames,
            "Blocked suppliers cannot receive new POs until released. T-code: MK05 / FK05.",
            "Suppliers"));
        }
        if (nReturns > 0) {
          aAlerts.push(that.buildAlert("Low", "SD-BILL",
            nReturns + " Credit Memos (Returns) MTD",
            "Return credit memos issued this month. Review quality complaints in QM module.",
            "Sales"));
        }

        oUI.setProperty("/alerts", aAlerts);
        oUI.setProperty("/alertCount", aAlerts.length);
        var nH = aAlerts.filter(function (a) { return a.priority === "High"; }).length;
        var nM = aAlerts.filter(function (a) { return a.priority === "Medium"; }).length;
        oUI.setProperty("/alertSummary", { high: nH, medium: nM, low: aAlerts.length - nH - nM });

        that.setLastRefresh();
      })
        .catch(function (e) { that.handleError(e, "Alerts"); })
        .finally(function () { that.setBusy(false); });
    },

    onCategoryFilter: function (oEvent) {
      var sKey = oEvent.getParameter("item").getKey();
      var oBinding = this.byId("listAlerts") &&
        this.byId("listAlerts").getBinding("items");
      if (!oBinding) { return; }
      oBinding.filter(sKey === "ALL" ? []
        : [new Filter("priority", FilterOperator.EQ, sKey)]);
    }
  });
});
