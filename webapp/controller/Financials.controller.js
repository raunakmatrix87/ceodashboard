/**
 * Financials.controller.js — AP/AR Monitoring via API_OPLACCTGDOC_SRV
 * ─────────────────────────────────────────────────────────────────────────────
 * Drives the AP/AR Monitoring tab using the Operational Accounting Document API.
 *
 * Service: API_OPLACCTGDOC_SRV (single service for both AP and AR)
 *   AccountType = 'K' → Vendor open items (AP)
 *   AccountType = 'D' → Customer open items (AR)
 *   IsCleared   = false → Open items only
 *
 * Note on credit limit: API_OPLACCTGDOC_SRV does not expose credit limit data.
 * Credit limit monitoring is available via API_CV_CUSTOMER_SRV if required separately.
 * This implementation replaces credit limit with dunning level tracking (DunningLevel).
 * ─────────────────────────────────────────────────────────────────────────────
 */
sap.ui.define([
  "./BaseController",
  "sap/ui/model/json/JSONModel",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/m/MessageToast",
  "com/company/ceodashboard/service/FinancialsService"
], function (BaseController, JSONModel, Filter, FilterOperator,
             MessageToast, FinancialsService) {
  "use strict";

  return BaseController.extend("com.company.ceodashboard.controller.Financials", {

    // ── Lifecycle ─────────────────────────────────────────────────────────

    onInit: function () {
      this.getRouter().getRoute("financials")
        .attachPatternMatched(this._load, this);

      this._oFinModel = new JSONModel({
        busy:        false,
        companyCode: "",
        ap: {
          kpis: { totalPayables:"—", overduePayables:"—", overduePct:"—",
                  openItems:"—", overdueItems:"—", blockedPayments:"—",
                  cashDiscountAtRisk:"—" },
          ageing:    { notYetDue:0, bucket1to30:0, bucket31to60:0, bucket61to90:0, bucketOver90:0 },
          ageingPct: { notYetDue:0, bucket1to30:0, bucket31to60:0, bucket61to90:0, bucketOver90:0 },
          vendors:   []
        },
        ar: {
          kpis: { totalReceivables:"—", overdueReceivables:"—", overduePct:"—",
                  openItems:"—", overdueItems:"—", highDunningItems:"—" },
          ageing:    { notYetDue:0, bucket1to30:0, bucket31to60:0, bucket61to90:0, bucketOver90:0 },
          ageingPct: { notYetDue:0, bucket1to30:0, bucket31to60:0, bucket61to90:0, bucketOver90:0 },
          customers: []
        },
        selectedVendor:   null,
        selectedCustomer: null,
        vendorItems:      [],
        customerItems:    [],
        itemDialogBusy:   false
      });
      this.getView().setModel(this._oFinModel, "fin");
    },

    // ── Load ──────────────────────────────────────────────────────────────

    _load: function () {
      var that = this;
      var oFin = this._oFinModel;
      var oSvc = this._getFinSvc();

      oFin.setProperty("/busy", true);
      this.setBusy(true);

      var sCC = oFin.getProperty("/companyCode") || undefined;

      Promise.all([
        oSvc.getAPKPIs(sCC),
        oSvc.getARKPIs(sCC)
      ]).then(function (aR) {
        var oAP = aR[0];
        var oAR = aR[1];

        // ── AP ──
        oFin.setProperty("/ap/kpis", {
          totalPayables:     oAP.totalPayablesFmt,
          overduePayables:   oAP.overduePayablesFmt,
          overduePct:        oAP.overduePct + "%",
          openItems:         String(oAP.openItemCount),
          overdueItems:      String(oAP.overdueItemCount),
          blockedPayments:   String(oAP.blockedPayments),
          cashDiscountAtRisk:oAP.cashDiscountAtRisk
        });
        oFin.setProperty("/ap/ageing",    oAP.ageing);
        oFin.setProperty("/ap/ageingPct", that._toPct(oAP.ageing));
        oFin.setProperty("/ap/vendors",   oAP.vendors);

        // ── AR ──
        oFin.setProperty("/ar/kpis", {
          totalReceivables:  oAR.totalReceivablesFmt,
          overdueReceivables:oAR.overdueReceivablesFmt,
          overduePct:        oAR.overduePct + "%",
          openItems:         String(oAR.openItemCount),
          overdueItems:      String(oAR.overdueItemCount),
          highDunningItems:  String(oAR.highDunningItems)
        });
        oFin.setProperty("/ar/ageing",    oAR.ageing);
        oFin.setProperty("/ar/ageingPct", that._toPct(oAR.ageing));
        oFin.setProperty("/ar/customers", oAR.customers);

        // ── Overview KPI tiles ──
        var oUI = that.getUIModel();
        oUI.setProperty("/kpis/totalPayables",       oAP.totalPayablesFmt);
        oUI.setProperty("/kpis/overduePayables",     oAP.overduePayablesFmt);
        oUI.setProperty("/kpis/totalReceivables",    oAR.totalReceivablesFmt);
        oUI.setProperty("/kpis/overdueReceivables",  oAR.overdueReceivablesFmt);
        oUI.setProperty("/kpis/highDunningItems",    String(oAR.highDunningItems));

        // ── Generate alerts ──
        var aAlerts = [];
        if (oAP.overduePct > 30) {
          aAlerts.push(that.buildAlert("High", "FI-AP",
            oAP.overduePct + "% of AP Overdue — " + oAP.overduePayablesFmt + " Past Due",
            oAP.overdueItemCount + " overdue payable items. Review: T-code FBL1N. " +
            "Cash discount at risk: " + oAP.cashDiscountAtRisk + ".",
            "AP"));
        } else if (oAP.overduePct > 15) {
          aAlerts.push(that.buildAlert("Medium", "FI-AP",
            oAP.overduePct + "% of AP Overdue — " + oAP.overduePayablesFmt,
            "Payables ageing deteriorating. Review vendor payment schedule. T-code: FBL1N.",
            "AP"));
        }
        if (oAP.blockedPayments > 0) {
          aAlerts.push(that.buildAlert("Medium", "FI-AP",
            oAP.blockedPayments + " Vendor Payments Blocked",
            "Items with PaymentBlockingReason set. Release via FBL1N / F110.",
            "AP"));
        }
        if (oAR.overduePct > 25) {
          aAlerts.push(that.buildAlert("High", "FI-AR",
            oAR.overduePct + "% of AR Overdue — " + oAR.overdueReceivablesFmt + " Outstanding",
            oAR.overdueItemCount + " overdue receivable items. Initiate dunning: F150. " +
            "High dunning level items: " + oAR.highDunningItems + ".",
            "AR"));
        }
        if (oAR.highDunningItems > 0) {
          aAlerts.push(that.buildAlert("High", "FI-AR",
            oAR.highDunningItems + " AR Item(s) at Dunning Level 3 or Higher",
            "Receivables at advanced dunning stage. Consider legal collection proceedings. T-code: F150 / FBL5N.",
            "AR"));
        }
        if (aAlerts.length) { that.pushAlerts(aAlerts); }

        that.setLastRefresh();
      })
      .catch(function (e) { that.handleError(e, "Financials"); })
      .finally(function () {
        oFin.setProperty("/busy", false);
        that.setBusy(false);
      });
    },

    // ── Filters ───────────────────────────────────────────────────────────

    onCompanyCodeChange: function (oEvent) {
      var sKey = oEvent.getParameter("selectedItem")
        ? oEvent.getParameter("selectedItem").getKey() : "";
      this._oFinModel.setProperty("/companyCode", sKey);
    },
    onApplyFilter: function () { this._load(); },

    onAPFilter: function (oEvent) {
      var sKey = oEvent.getParameter("item").getKey();
      var oB   = this.byId("tableVendors") && this.byId("tableVendors").getBinding("items");
      if (!oB) { return; }
      var aF = [];
      if (sKey === "OVERDUE") { aF.push(new Filter("overdueTotal",  FilterOperator.GT, 0)); }
      if (sKey === "BLOCKED") { aF.push(new Filter("blockedItems",  FilterOperator.GT, 0)); }
      if (sKey === "CLEAN")   { aF.push(new Filter("overdueTotal",  FilterOperator.EQ, 0)); }
      oB.filter(aF);
    },
    onAPSearch: function (oEvent) {
      var sQ = oEvent.getParameter("query") || oEvent.getParameter("newValue") || "";
      var oB = this.byId("tableVendors") && this.byId("tableVendors").getBinding("items");
      if (!oB) { return; }
      oB.filter(!sQ ? [] : [new Filter({ filters: [
        new Filter("supplier",     FilterOperator.Contains, sQ),
        new Filter("supplierName", FilterOperator.Contains, sQ)
      ], and: false })]);
    },

    onARFilter: function (oEvent) {
      var sKey = oEvent.getParameter("item").getKey();
      var oB   = this.byId("tableCustomers") && this.byId("tableCustomers").getBinding("items");
      if (!oB) { return; }
      var aF = [];
      if (sKey === "OVERDUE")  { aF.push(new Filter("overdueTotal",     FilterOperator.GT, 0)); }
      if (sKey === "DUNNED")   { aF.push(new Filter("maxDunningLevel",  FilterOperator.GT, 0)); }
      if (sKey === "CLEAN")    { aF.push(new Filter("overdueTotal",     FilterOperator.EQ, 0)); }
      oB.filter(aF);
    },
    onARSearch: function (oEvent) {
      var sQ = oEvent.getParameter("query") || oEvent.getParameter("newValue") || "";
      var oB = this.byId("tableCustomers") && this.byId("tableCustomers").getBinding("items");
      if (!oB) { return; }
      oB.filter(!sQ ? [] : [new Filter({ filters: [
        new Filter("customer",     FilterOperator.Contains, sQ),
        new Filter("customerName", FilterOperator.Contains, sQ)
      ], and: false })]);
    },

    // ── Vendor detail dialog ──────────────────────────────────────────────

    onVendorPress: function (oEvent) {
      var that   = this;
      var oCtx   = (oEvent.getParameter("listItem") || oEvent.getSource())
                     .getBindingContext("fin");
      if (!oCtx) { return; }
      var oVendor = oCtx.getObject();
      this._oFinModel.setProperty("/selectedVendor", oVendor);
      this._oFinModel.setProperty("/vendorItems",    []);

      if (!this._oVendorDialog) {
        this._oVendorDialog = sap.ui.xmlfragment(
          "com.company.ceodashboard.view.FinancialsItemDialog", this);
        this.getView().addDependent(this._oVendorDialog);
        this._oVendorDialog.setModel(this._oFinModel, "fin");
      }
      this._oFinModel.setProperty("/itemDialogBusy", true);
      this._oVendorDialog.open();

      this._getFinSvc().getAPItemsForVendor(oVendor.supplier, oVendor.companyCode)
        .then(function (oData) {
          var svc = that._getFinSvc();
          var aItems = (oData.results || []).map(function (r) {
            var nDO = svc.daysOverdue(r.NetDueDate);
            return {
              documentNumber: r.AccountingDocument,
              docType:        r.AccountingDocumentType || "—",
              docDate:        r.DocumentDate,
              dueDate:        r.NetDueDate,
              amount:         r.AmountInCompanyCodeCurrency,
              currency:       r.CompanyCodeCurrency || r.TransactionCurrency,
              reference:      r.DocumentReferenceID || "—",
              itemText:       r.ItemText            || "—",
              paymentTerms:   r.PaymentTerms        || "—",
              purchaseOrder:  r.PurchasingDocument  || "—",
              isBlocked:      !!(r.PaymentBlockingReason && r.PaymentBlockingReason !== ""),
              blockedState:   (r.PaymentBlockingReason && r.PaymentBlockingReason !== "") ? "Error" : "None",
              daysOverdue:    nDO,
              overdueState:   nDO > 60 ? "Error" : nDO > 0 ? "Warning" : "None"
            };
          });
          that._oFinModel.setProperty("/vendorItems", aItems);
        })
        .catch(function (e) { MessageToast.show("Could not load vendor items: " + e.message); })
        .finally(function () { that._oFinModel.setProperty("/itemDialogBusy", false); });
    },
    onCloseVendorDialog: function () { if (this._oVendorDialog) { this._oVendorDialog.close(); } },

    // ── Customer detail dialog ────────────────────────────────────────────

    onCustomerPress: function (oEvent) {
      var that     = this;
      var oCtx     = (oEvent.getParameter("listItem") || oEvent.getSource())
                       .getBindingContext("fin");
      if (!oCtx) { return; }
      var oCustomer = oCtx.getObject();
      this._oFinModel.setProperty("/selectedCustomer", oCustomer);
      this._oFinModel.setProperty("/customerItems",    []);

      if (!this._oCustomerDialog) {
        this._oCustomerDialog = sap.ui.xmlfragment(
          "com.company.ceodashboard.view.FinancialsCustomerDialog", this);
        this.getView().addDependent(this._oCustomerDialog);
        this._oCustomerDialog.setModel(this._oFinModel, "fin");
      }
      this._oFinModel.setProperty("/itemDialogBusy", true);
      this._oCustomerDialog.open();

      this._getFinSvc().getARItemsForCustomer(oCustomer.customer, oCustomer.companyCode)
        .then(function (oData) {
          var svc = that._getFinSvc();
          var aItems = (oData.results || []).map(function (r) {
            var nDO = svc.daysOverdue(r.NetDueDate);
            return {
              documentNumber: r.AccountingDocument,
              docType:        r.AccountingDocumentType || "—",
              docDate:        r.DocumentDate,
              dueDate:        r.NetDueDate,
              amount:         r.AmountInCompanyCodeCurrency,
              currency:       r.CompanyCodeCurrency || r.TransactionCurrency,
              reference:      r.DocumentReferenceID || "—",
              itemText:       r.ItemText            || "—",
              paymentTerms:   r.PaymentTerms        || "—",
              salesDocument:  r.SalesDocument       || "—",
              billingDoc:     r.BillingDocument     || "—",
              dunningLevel:   r.DunningLevel        || "—",
              dunningState:   parseInt(r.DunningLevel || 0) >= 3 ? "Error"
                            : parseInt(r.DunningLevel || 0) >= 1 ? "Warning" : "None",
              isBlocked:      !!(r.PaymentBlockingReason && r.PaymentBlockingReason !== ""),
              blockedState:   (r.PaymentBlockingReason && r.PaymentBlockingReason !== "") ? "Error" : "None",
              daysOverdue:    nDO,
              overdueState:   nDO > 60 ? "Error" : nDO > 0 ? "Warning" : "None"
            };
          });
          that._oFinModel.setProperty("/customerItems", aItems);
        })
        .catch(function (e) { MessageToast.show("Could not load customer items: " + e.message); })
        .finally(function () { that._oFinModel.setProperty("/itemDialogBusy", false); });
    },
    onCloseCustomerDialog: function () { if (this._oCustomerDialog) { this._oCustomerDialog.close(); } },

    // ── Export ────────────────────────────────────────────────────────────

    onExportAP: function () {
      var aData = this._oFinModel.getProperty("/ap/vendors") || [];
      if (!aData.length) { MessageToast.show("No AP data to export."); return; }
      sap.ui.require(["sap/ui/export/Spreadsheet"], function (Spreadsheet) {
        new Spreadsheet({
          workbook: { columns: [
            { label:"Supplier",      property:"supplier"      },
            { label:"Supplier Name", property:"supplierName"  },
            { label:"Total Open",    property:"totalAmount",    type:"Number" },
            { label:"Overdue",       property:"overdueTotal",   type:"Number" },
            { label:"Overdue %",     property:"overduePct",     type:"Number" },
            { label:"1–30 Days",     property:"overdue1to30",   type:"Number" },
            { label:"31–60 Days",    property:"overdue31to60",  type:"Number" },
            { label:"61–90 Days",    property:"overdue61to90",  type:"Number" },
            { label:">90 Days",      property:"overdueOver90",  type:"Number" },
            { label:"Open Items",    property:"openItems",      type:"Number" },
            { label:"Blocked",       property:"blockedItems",   type:"Number" },
            { label:"Currency",      property:"currency"       }
          ]},
          dataSource: aData,
          worker: false,
          fileName: "AP_OpenItems_" + new Date().toISOString().slice(0,10) + ".xlsx"
        }).build().then(function (oSheet) { oSheet.destroy(); });
      });
    },

    onExportAR: function () {
      var aData = this._oFinModel.getProperty("/ar/customers") || [];
      if (!aData.length) { MessageToast.show("No AR data to export."); return; }
      sap.ui.require(["sap/ui/export/Spreadsheet"], function (Spreadsheet) {
        new Spreadsheet({
          workbook: { columns: [
            { label:"Customer",       property:"customer"        },
            { label:"Customer Name",  property:"customerName"    },
            { label:"Total Open",     property:"totalAmount",     type:"Number" },
            { label:"Overdue",        property:"overdueTotal",    type:"Number" },
            { label:"Overdue %",      property:"overduePct",      type:"Number" },
            { label:"1–30 Days",      property:"overdue1to30",    type:"Number" },
            { label:"31–60 Days",     property:"overdue31to60",   type:"Number" },
            { label:"61–90 Days",     property:"overdue61to90",   type:"Number" },
            { label:">90 Days",       property:"overdueOver90",   type:"Number" },
            { label:"Open Items",     property:"openItems",       type:"Number" },
            { label:"Dunning Level",  property:"maxDunningLevel", type:"Number" },
            { label:"Currency",       property:"currency"        }
          ]},
          dataSource: aData,
          worker: false,
          fileName: "AR_OpenItems_" + new Date().toISOString().slice(0,10) + ".xlsx"
        }).build().then(function (oSheet) { oSheet.destroy(); });
      });
    },

    // ── Internal helpers ─────────────────────────────────────────────────

    _getFinSvc: function () {
      if (!this._oFinSvc) {
        this._oFinSvc = new FinancialsService(this.getOwnerComponent());
      }
      return this._oFinSvc;
    },

    _toPct: function (oA) {
      var t = (oA.notYetDue||0)+(oA.bucket1to30||0)+(oA.bucket31to60||0)+(oA.bucket61to90||0)+(oA.bucketOver90||0);
      if (!t) { return { notYetDue:0, bucket1to30:0, bucket31to60:0, bucket61to90:0, bucketOver90:0 }; }
      return {
        notYetDue:    Math.round((oA.notYetDue   ||0)/t*100),
        bucket1to30:  Math.round((oA.bucket1to30  ||0)/t*100),
        bucket31to60: Math.round((oA.bucket31to60 ||0)/t*100),
        bucket61to90: Math.round((oA.bucket61to90 ||0)/t*100),
        bucketOver90: Math.round((oA.bucketOver90 ||0)/t*100)
      };
    }
  });
});
