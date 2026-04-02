sap.ui.define([
  "sap/ui/base/Object",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/ui/model/Sorter"
], function (BaseObject, Filter, FilterOperator, Sorter) {
  "use strict";

  return BaseObject.extend("com.company.ceodashboard.service.ODataService", {

    /**
     * @param {sap.ui.core.UIComponent} oComponent
     */
    constructor: function (oComponent) {
      this._proc = oComponent.getModel("procurement");
      this._sales = oComponent.getModel("sales");
      this._bp = oComponent.getModel("bp");
      this._billing = oComponent.getModel("billing");
    },

    // ═══════════════════════════════════════════════════════
    // MM — PROCUREMENT  (MM_PUR_PO_MAINT_V2_SRV)
    // ═══════════════════════════════════════════════════════

    /** GET /PurchaseOrders with optional filters */
    // getPurchaseOrders: function (oOpts) {
    //   oOpts = oOpts || {};
    //   var aF = [];
    //   if (oOpts.fiscalYear) {
    //     aF.push(new Filter("PurchasingDocumentDate", FilterOperator.GE,
    //       new Date(oOpts.fiscalYear + "-01-01")));
    //     aF.push(new Filter("PurchasingDocumentDate", FilterOperator.LE,
    //       new Date(oOpts.fiscalYear + "-12-31")));
    //   }
    //   if (oOpts.status) {
    //     aF.push(new Filter("PurchaseOrderStatus", FilterOperator.EQ, oOpts.status));
    //   }
    //   if (oOpts.excludeStatus) {
    //     aF.push(new Filter("PurchaseOrderStatus", FilterOperator.NE, oOpts.excludeStatus));
    //   }
    //   return this._read(this._proc, "/PurchaseOrderItem", {
    //     filters: aF,
    //     urlParameters: {
    //       "$top": oOpts.top || "200",
    //       "$orderby": "NetAmount desc",
    //       "$select": [
    //         "PurchaseOrder", "Material", 
    //         "NetAmount", "DocumentCurrency",
    //          "IsCompletelyDelivered",
    //         "GoodsReceiptIsExpected", "InvoiceIsExpected", "CompanyCode"
    //       ].join(",")
    //     }
    //   });
    // },

    getPurchaseOrders: function (oOpts) {
      oOpts = oOpts || {};

      var aFilters = [];

      if (oOpts.fiscalYear) {
        aFilters.push(
          new Filter("PurchasingDocumentDate", FilterOperator.GE,
            new Date(oOpts.fiscalYear + "-01-01"))
        );
        aFilters.push(
          new Filter("PurchasingDocumentDate", FilterOperator.LE,
            new Date(oOpts.fiscalYear + "-12-31"))
        );
      }

      if (oOpts.status) {
        aFilters.push(
          new Filter("PurchaseOrderStatus", FilterOperator.EQ, oOpts.status)
        );
      }

      if (oOpts.excludeStatus) {
        aFilters.push(
          new Filter("PurchaseOrderStatus", FilterOperator.NE, oOpts.excludeStatus)
        );
      }

      var oBinding = this._proc.bindList(
        "/PurchaseOrderItem",
        null,
        [new Sorter("NetAmount", true)], // descending
        aFilters,
        {
          $select: [
            "PurchaseOrder", "Material",
            "NetAmount", "DocumentCurrency",
            "IsCompletelyDelivered",
            "GoodsReceiptIsExpected",
            "InvoiceIsExpected",
            "CompanyCode"
          ].join(",")
        }
      );

      return oBinding.requestContexts(0, oOpts.top || 200).then(function (aContexts) {
        return {
          results: aContexts.map(function (oCtx) {
            return oCtx.getObject();
          })
        };
      });
    },

    getBlockedPOItems: function (iTop) {
      var oBinding = this._proc.bindList(
        "/PurchaseOrderItem",
        null,
        null,
        null,
        {
          $filter: "PurgItemIsBlockedForDelivery eq true",
          $select: "PurchaseOrder,Material,NetAmount,DocumentCurrency"
        }
      );

      return oBinding.requestContexts(0, iTop || 5).then(function (aContexts) {
        var aData = aContexts.map(function (oCtx) {
          return oCtx.getObject();
        });

        return {
          results: aData,   // keeps your old structure
          count: aData.length
        };
      });
    },

    /** GET /PurchaseOrderItems — used for overdue detection and spend by material group */
    getPurchaseOrderItems: function (oOpts) {
      oOpts = oOpts || {};
      var aF = [];
      if (oOpts.overdueOnly) {
        aF.push(new Filter("ScheduleLineDeliveryDate", FilterOperator.LT, new Date()));
        aF.push(new Filter("PurchaseOrderStatus", FilterOperator.NE, "C"));
      }
      return this._read(this._proc, "/PurchaseOrderItems", {
        filters: aF,
        urlParameters: {
          "$top": oOpts.top || "500",
          "$select": [
            "PurchaseOrder", "PurchaseOrderItem", "Material", "MaterialGroup",
            "NetPriceAmount", "DocumentCurrency",
            "ScheduleLineDeliveryDate", "PurchaseOrderStatus"
          ].join(",")
        }
      });
    },

    /** GET /PurchaseRequisitions */
    getPurchaseRequisitions: function (oOpts) {
      oOpts = oOpts || {};
      return this._read(this._proc, "/PurchaseRequisitions", {
        filters: [],
        urlParameters: {
          "$top": oOpts.top || "100",
          "$orderby": "CreationDate desc",
          "$select": [
            "PurchaseRequisition", "PurchaseRequisitionStatus",
            "Material", "MaterialGroup", "TotalNetAmount",
            "DocumentCurrency", "CreationDate", "PurchasingGroup"
          ].join(",")
        }
      });
    },

    /**
     * Parallel KPI queries for procurement tab:
     * Returns Promise<[openData, overdueData, blockedData]>
     */
    // getProcurementKPIs: function (sYear) {
    //   sYear = sYear || new Date().getFullYear().toString();
    //   var sFrom = sYear + "-01-01T00:00:00";
    //   var sTo   = sYear + "-12-31T23:59:59";
    //   var sToday = new Date().toISOString().slice(0, 10) + "T00:00:00";

    //   var pOpen = this._read(this._proc, "/PurchaseOrderItem", {
    //     urlParameters: {
    //       "$inlinecount": "allpages", "$top": "0",
    //       "$filter": "IsCompletelyDelivered ne true and " 
    //     }
    //   });
    //   var pOverdue = this._read(this._proc, "/PurchaseOrderItem", {
    //     urlParameters: {
    //       "$inlinecount": "allpages", "$top": "0",
    //       "$filter": "IsCompletelyDelivered eq true"
    //     }
    //   });
    //   var pBlocked = this._read(this._proc, "/PurchaseOrderItem", {
    //     urlParameters: {
    //       "$inlinecount": "allpages", "$top": "0",
    //       "$filter": "PurgItemIsBlockedForDelivery eq true"
    //     }
    //   });
    //   return Promise.all([pOpen, pOverdue, pBlocked]);
    // },


    getProcurementKPIs: function (sYear) {
      sYear = sYear || new Date().getFullYear().toString();

      var sToday = new Date().toISOString().slice(0, 10);

      var pOpen = this._readCount(
        this._proc,
        "/PurchaseOrderItem",
        "IsCompletelyDelivered eq false"
      );

      var pOverdue = this._readCount(
        this._proc,
        "/PurchaseOrderItem",
        "IsCompletelyDelivered eq true"
      );

      var pBlocked = this._readCount(
        this._proc,
        "/PurchaseOrderItem",
        "PurgItemIsBlockedForDelivery eq true"
      );

      return Promise.all([pOpen, pOverdue, pBlocked]);
    },

    // ═══════════════════════════════════════════════════════
    // SD — SALES ORDERS  (SD_F1493_SALESORDER_MANAGE_SRV)
    // ═══════════════════════════════════════════════════════

    /** GET /SalesOrders with optional filters */
    getSalesOrders: function (oOpts) {
      oOpts = oOpts || {};
      var aF = [];
      if (oOpts.dateFrom) {
        aF.push(new Filter("SalesOrderDate", FilterOperator.GE, oOpts.dateFrom));
      }
      if (oOpts.dateTo) {
        aF.push(new Filter("SalesOrderDate", FilterOperator.LE, oOpts.dateTo));
      }
      if (oOpts.salesOrg) {
        aF.push(new Filter("SalesOrganization", FilterOperator.EQ, oOpts.salesOrg));
      }
      if (oOpts.blockedOnly) {
        aF.push(new Filter("DeliveryBlockReason", FilterOperator.NE, ""));
      }
      return this._read(this._sales, "/A_SalesOrder", {
        filters: aF,
        urlParameters: {
          "$top": oOpts.top || "200",
          "$orderby": "TotalNetAmount desc",
          "$select": [
            "SalesOrder", "SalesOrderType", "SalesOrganization",
            "SoldToParty",
            "TotalNetAmount", "TransactionCurrency",
            "SalesOrderDate", "RequestedDeliveryDate",
            "OverallSDProcessStatus", "OverallDeliveryStatus",
            "DeliveryBlockReason"
          ].join(",")
        }
      });
    },

    /**
     * Sales KPI parallel queries
     * Returns Promise<[openCount, blockedCount]>
     */
    getSalesKPIs: function (oDateFrom, oDateTo) {
      var sFrom = this._dt(oDateFrom || this._monthStart());
      var sTo = this._dt(oDateTo || new Date());
      var pOpen = this._read(this._sales, "/A_SalesOrder", {
        urlParameters: {
          "$inlinecount": "allpages", "$top": "0",
          "$filter": "SalesOrderDate ge datetime'" + sFrom + "' and " +
            "SalesOrderDate le datetime'" + sTo + "' and " +
            "OverallSDProcessStatus ne 'C'"
        }
      });
      var pBlocked = this._read(this._sales, "/A_SalesOrder", {
        urlParameters: {
          "$inlinecount": "allpages", "$top": "0",
          "$filter": "DeliveryBlockReason ne '' and " +
            "SalesOrderDate ge datetime'" + sFrom + "'"
        }
      });
      return Promise.all([pOpen, pBlocked]);
    },

    // ═══════════════════════════════════════════════════════
    // SD — BILLING  (SD_INVOICE_POST_SRV)
    // ═══════════════════════════════════════════════════════

    /** GET /BillingDocument — type F2 = Invoice, G2 = Credit Memo */
    getBillingDocuments: function (oOpts) {
      oOpts = oOpts || {};
      var aF = [];
      if (oOpts.dateFrom) {
        aF.push(new Filter("BillingDocumentDate", FilterOperator.GE, oOpts.dateFrom));
      }
      if (oOpts.dateTo) {
        aF.push(new Filter("BillingDocumentDate", FilterOperator.LE, oOpts.dateTo));
      }
      if (oOpts.type) {
        aF.push(new Filter("BillingDocumentType", FilterOperator.EQ, oOpts.type));
      }
      if (oOpts.salesOrg) {
        aF.push(new Filter("SalesOrganization", FilterOperator.EQ, oOpts.salesOrg));
      }
      return this._read(this._billing, "/A_BillingDocument", {
        filters: aF,
        urlParameters: {
          "$top": oOpts.top || "500",
          "$orderby": "BillingDocumentDate desc",
          "$select": [
            "BillingDocument", "BillingDocumentType", "SalesOrganization",
            "BillingDocumentDate", "SoldToParty",
            "TotalNetAmount", "TransactionCurrency"
          ].join(",")
        }
      });
    },

    // ═══════════════════════════════════════════════════════
    // MM — BUSINESS PARTNER  (API_BUSINESS_PARTNER)
    // ═══════════════════════════════════════════════════════

    /** GET /A_Supplier */
    getSuppliers: function (oOpts) {
      oOpts = oOpts || {};
      var aF = [];
      if (oOpts.isBlocked !== undefined) {
        aF.push(new Filter("PostingIsBlocked", FilterOperator.EQ, oOpts.isBlocked));
      }
      // if (oOpts.country) {
      //   aF.push(new Filter("Country", FilterOperator.EQ, oOpts.country));
      // }
      return this._read(this._bp, "/A_Supplier", {
        filters: aF,
        urlParameters: {
          "$top": oOpts.top || "500",
          "$select": [
            "Supplier", "SupplierName",
            "Industry", "SupplierAccountGroup",
            "CreationDate", "PostingIsBlocked", "PurchasingIsBlocked"
          ].join(",")
        }
      });
    },

    // ═══════════════════════════════════════════════════════
    // UTILITY
    // ═══════════════════════════════════════════════════════

    /**
     * Aggregate records by a key field, summing an amount field.
     * Returns [{key, label, total, count}] sorted by total desc.
     */
    aggregateBy: function (aRecs, sKey, sLabel, sAmount) {
      var oMap = {};
      aRecs.forEach(function (r) {
        var k = r[sKey] || "Unknown";
        var l = r[sLabel] || k;
        var v = parseFloat(r[sAmount]) || 0;
        if (!oMap[k]) { oMap[k] = { key: k, label: l, total: 0, count: 0 }; }
        oMap[k].total += v;
        oMap[k].count++;
      });
      return Object.values(oMap).sort(function (a, b) { return b.total - a.total; });
    },

    /** Format a number as a short currency string */
    fmtAmount: function (v, sCur) {
      var f = parseFloat(v);
      if (isNaN(f)) { return "—"; }
      var p = sCur === "EUR" ? "€" : sCur === "USD" ? "$" : (sCur || "");
      if (Math.abs(f) >= 1e9) { return p + (f / 1e9).toFixed(2) + "B"; }
      if (Math.abs(f) >= 1e6) { return p + (f / 1e6).toFixed(2) + "M"; }
      if (Math.abs(f) >= 1e3) { return p + (f / 1e3).toFixed(1) + "K"; }
      return p + f.toFixed(2);
    },

    /** First day of current calendar month */
    _monthStart: function () {
      var d = new Date();
      return new Date(d.getFullYear(), d.getMonth(), 1);
    },

    /** Date → OData datetime literal string */
    _dt: function (d) {
      return d.toISOString().slice(0, 10) + "T00:00:00";
    },

    /** Promisified oModel.read() */
    _read: function (oModel, sPath, oOpts) {
      return new Promise(function (resolve, reject) {
        oModel.read(sPath, {
          filters: oOpts.filters || [],
          sorters: oOpts.sorters || [],
          urlParameters: oOpts.urlParameters || {},
          success: function (oData) { resolve(oData); },
          error: function (oErr) {
            var sMsg = "OData error";
            try { sMsg = JSON.parse(oErr.responseText).error.message.value; } catch (e) { }
            reject(new Error(sPath + ": " + sMsg));
          }
        });
      });
    },
    _readCount: function (oModel, sPath, sFilter) {
      var oListBinding = oModel.bindList(sPath, null, null, null, {
        $filter: sFilter,
        $count: true
      });

      return oListBinding.requestContexts().then(function () {
        return oListBinding.getLength(); // now works reliably
      });
    },
  });
});
