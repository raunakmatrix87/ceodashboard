/**
 * FinancialsService.js — API_OPLACCTGDOC_SRV
 * ─────────────────────────────────────────────────────────────────────────────
 * AP and AR open item monitoring via the SAP Operational Accounting Document API.
 * Single OData service for both AP and AR — distinguished by AccountType filter.
 *
 * Service:  API_OPLACCTGDOC_SRV  (Operational Accounting Document)
 * SAP API Hub: "Accounting Document – Operational"
 * Activate: /IWFND/MAINT_SERVICE → API_OPLACCTGDOC_SRV
 *
 * Entity:   A_OperationalAcctgDocItem
 *   AccountType = 'K' (Kreditor) → Vendor open items  → AP monitoring
 *   AccountType = 'D' (Debitor)  → Customer open items → AR monitoring
 *   IsCleared   = false          → Open (uncleared) items only
 *
 * Typical document types:
 *   AP: KR (Vendor Invoice), KZ (Vendor Payment), KG (Vendor Credit Memo)
 *   AR: DR (Customer Invoice), DZ (Customer Payment), DG (Customer Credit Memo)
 *
 * Analytics computed client-side from NetDueDate vs today:
 *   - Ageing buckets (not-yet-due / 1–30 / 31–60 / 61–90 / >90 days)
 *   - Overdue % per vendor / customer
 *   - Payment-blocked items (PaymentBlockingReason ne '')
 *   - Cash discount at risk (CashDiscount1DueDate < today)
 *   - Dunning level tracking (DunningLevel, AR only)
 *
 * Note: Credit limit data is not available in API_OPLACCTGDOC_SRV.
 *       The credit limit columns from the previous implementation (API_CV_CUSTOMER_SRV)
 *       are replaced by dunning level analysis in the AR table.
 * ─────────────────────────────────────────────────────────────────────────────
 */
sap.ui.define([
  "sap/ui/base/Object",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/ui/model/Sorter"
], function (BaseObject, Filter, FilterOperator, Sorter) {
  "use strict";

  // $select fields fetched for every line item query
  var ITEM_SELECT = [
    "CompanyCode","AccountingDocument","AccountingDocumentItem","FiscalYear",
    "FinancialAccountType",
    "Supplier","SupplierName",
    "Customer","CustomerName",
    "AccountingDocumentType",
    "DocumentDate","PostingDate","NetDueDate","DueCalculationBaseDate",
    "AmountInCompanyCodeCurrency","CompanyCodeCurrency",
    "AmountInTransactionCurrency","TransactionCurrency",
    "PaymentTerms","CashDiscount1Days","CashDiscount1Percent","CashDiscount1DueDate",
    "IsCleared","ClearingAccountingDocument",
    "PaymentBlockingReason",
    "DunningLevel","LastDunningDate",
    "DocumentReferenceID","AssignmentReference","DocumentItemText",
    "PurchasingDocument","SalesDocument","BillingDocument"
  ].join(",");

  return BaseObject.extend("com.company.ceodashboard.service.FinancialsService", {

    constructor: function (oComponent) {
      // Single model for both AP and AR — keyed "acctgdoc" in manifest
      this._acctg = oComponent.getModel("acctgdoc");
    },

    // ═══════════════════════════════════════════════════════════════════════
    // BASE QUERY — A_OperationalAcctgDocItem
    // Both AP (K) and AR (D) use this method; AccountType is the discriminator.
    // ═══════════════════════════════════════════════════════════════════════

    /**
     * Fetch open accounting document items for a given AccountType.
     *
     * @param {string}  sAccountType  'K' = Vendor (AP)  |  'D' = Customer (AR)
     * @param {object}  [oOpts]
     * @param {string}  [oOpts.companyCode]
     * @param {string}  [oOpts.supplier]    Filter to a single vendor (AP)
     * @param {string}  [oOpts.customer]    Filter to a single customer (AR)
     * @param {boolean} [oOpts.overdueOnly] Only items past NetDueDate
     * @param {boolean} [oOpts.blockedOnly] Only payment-blocked items
     * @param {string}  [oOpts.top='500']
     */
    getOpenItems: function (sAccountType, oOpts) {
      oOpts = oOpts || {};

      var aF = [
        new Filter("IsCleared",   FilterOperator.EQ, false),
        new Filter("FinancialAccountType", FilterOperator.EQ, sAccountType)
      ];
      if (oOpts.companyCode) {
        aF.push(new Filter("CompanyCode", FilterOperator.EQ, oOpts.companyCode));
      }
      if (oOpts.supplier) {
        aF.push(new Filter("Supplier", FilterOperator.EQ, oOpts.supplier));
      }
      if (oOpts.customer) {
        aF.push(new Filter("Customer", FilterOperator.EQ, oOpts.customer));
      }
      if (oOpts.overdueOnly) {
        aF.push(new Filter("NetDueDate", FilterOperator.LT, new Date()));
      }
      if (oOpts.blockedOnly) {
        aF.push(new Filter("PaymentBlockingReason", FilterOperator.NE, ""));
      }

      return this._read(this._acctg, "/A_OperationalAcctgDocItemCube", {
        filters: aF,
        sorters: [new Sorter("NetDueDate", false)],  // oldest-due first
        urlParameters: {
          "$top":    String(oOpts.top || "500"),
          "$select": ITEM_SELECT
        }
      });
    },

    // ═══════════════════════════════════════════════════════════════════════
    // AP — ACCOUNTS PAYABLE  (AccountType = 'K')
    // ═══════════════════════════════════════════════════════════════════════

    /**
     * Fetch AP open items and compute full analytics.
     * Two parallel calls: open items + blocked items count.
     */
    getAPKPIs: function (sCompanyCode) {
      var that = this;
      return Promise.all([
        this.getOpenItems("K", { companyCode: sCompanyCode, top: "1000" }),
        this.getOpenItems("K", { companyCode: sCompanyCode, blockedOnly: true, top: "0" })
          .catch(function () { return { __count: "0" }; })  // graceful: inlinecount may not work with blockedOnly+top:0
      ]).then(function (aR) {
        var aItems = aR[0].results || [];
        // Count blocked from items list (more reliable than second query with $top=0)
        var nBlocked = aItems.filter(function (r) {
          return r.PaymentBlockingReason && r.PaymentBlockingReason !== "";
        }).length;
        return that._computeAPKPIs(aItems, nBlocked);
      });
    },

    /**
     * Fetch all open items for a single vendor — used in the detail dialog.
     */
    getAPItemsForVendor: function (sSupplier, sCompanyCode) {
      return this.getOpenItems("K", {
        supplier:    sSupplier,
        companyCode: sCompanyCode,
        top:         "100"
      });
    },

    // ═══════════════════════════════════════════════════════════════════════
    // AR — ACCOUNTS RECEIVABLE  (AccountType = 'D')
    // ═══════════════════════════════════════════════════════════════════════

    /**
     * Fetch AR open items and compute full analytics.
     */
    getARKPIs: function (sCompanyCode) {
      var that = this;
      return this.getOpenItems("D", { companyCode: sCompanyCode, top: "1000" })
        .then(function (oData) {
          return that._computeARKPIs(oData.results || []);
        });
    },

    /**
     * Fetch all open items for a single customer — used in the detail dialog.
     */
    getARItemsForCustomer: function (sCustomer, sCompanyCode) {
      return this.getOpenItems("D", {
        customer:    sCustomer,
        companyCode: sCompanyCode,
        top:         "100"
      });
    },

    /**
     * Load both AP and AR KPIs in parallel.
     * Used by Overview.controller.js and Alerts.controller.js.
     */
    loadFinancialsKPIs: function (sCompanyCode) {
      return Promise.all([
        this.getAPKPIs(sCompanyCode),
        this.getARKPIs(sCompanyCode)
      ]).then(function (aR) {
        return { ap: aR[0], ar: aR[1] };
      });
    },

    // ═══════════════════════════════════════════════════════════════════════
    // ANALYTICS ENGINES  (client-side from A_OperationalAcctgDocItem items)
    // ═══════════════════════════════════════════════════════════════════════

    /**
     * Build AP KPIs and per-vendor breakdown from raw line items.
     * Ageing derived from NetDueDate vs today. No pre-aggregated stats entity.
     * @private
     */
    _computeAPKPIs: function (aItems, nBlockedCount) {
      var svc  = this;
      var oNow = new Date();

      // Portfolio totals
      var fTotal = 0, fNotYetDue = 0, f1to30 = 0, f31to60 = 0, f61to90 = 0, fOver90 = 0;
      var nItems = 0, nOverdueItems = 0;
      var fCashDiscAtRisk = 0;
      var sCurrency = "";

      // Per-vendor accumulator
      var oVendorMap = {};

      aItems.forEach(function (r) {
        var fAmt = Math.abs(parseFloat(r.AmountInCompanyCodeCurrency || 0));
        if (!sCurrency && r.CompanyCodeCurrency) { sCurrency = r.CompanyCodeCurrency; }

        var nDaysOvr  = svc._daysOverdue(r.NetDueDate);
        var sBucket   = svc._ageBucket(nDaysOvr);

        // Portfolio
        fTotal += fAmt;
        nItems++;
        if (nDaysOvr > 0) { fNotYetDue; nOverdueItems++; }
        // note: switch on bucket for both total and overdue tracking
        if      (sBucket === "notYetDue") { fNotYetDue += fAmt; }
        else if (sBucket === "b1to30")    { f1to30     += fAmt; }
        else if (sBucket === "b31to60")   { f31to60    += fAmt; }
        else if (sBucket === "b61to90")   { f61to90    += fAmt; }
        else                              { fOver90    += fAmt; }

        // Cash discount at risk: discount window has expired but invoice still open
        if (r.CashDiscount1DueDate) {
          var oCD = r.CashDiscount1DueDate instanceof Date
            ? r.CashDiscount1DueDate : new Date(r.CashDiscount1DueDate);
          if (oCD < oNow) {
            var fDiscPct = parseFloat(r.CashDiscount1Percent || 0) / 100;
            fCashDiscAtRisk += fAmt * fDiscPct;
          }
        }

        // Per-vendor
        var sVendor = r.Supplier || "_UNKNOWN_";
        if (!oVendorMap[sVendor]) {
          oVendorMap[sVendor] = {
            supplier: sVendor, supplierName: r.SupplierName || sVendor,
            companyCode: r.CompanyCode || "",
            currency: r.CompanyCodeCurrency || sCurrency,
            totalAmount: 0, overdueTotal: 0, openItems: 0, overdueItems: 0,
            notYetDue: 0, overdue1to30: 0, overdue31to60: 0, overdue61to90: 0, overdueOver90: 0,
            paymentTerms: r.PaymentTerms || "—",
            blockedItems: 0, cashDiscAtRisk: 0
          };
        }
        var v = oVendorMap[sVendor];
        v.totalAmount += fAmt;
        v.openItems++;
        if (nDaysOvr > 0) { v.overdueTotal += fAmt; v.overdueItems++; }
        if      (sBucket === "notYetDue") { v.notYetDue    += fAmt; }
        else if (sBucket === "b1to30")    { v.overdue1to30  += fAmt; }
        else if (sBucket === "b31to60")   { v.overdue31to60 += fAmt; }
        else if (sBucket === "b61to90")   { v.overdue61to90 += fAmt; }
        else                              { v.overdueOver90 += fAmt; }
        if (r.PaymentBlockingReason && r.PaymentBlockingReason !== "") { v.blockedItems++; }
      });

      var fOverdue    = f1to30 + f31to60 + f61to90 + fOver90;
      var nOverduePct = fTotal ? Math.round(fOverdue / fTotal * 100) : 0;

      var aVendors = Object.values(oVendorMap).map(function (v) {
        var fPct = v.totalAmount ? Math.round(v.overdueTotal / v.totalAmount * 100) : 0;
        v.overduePct      = fPct;
        v.totalAmountFmt  = svc.fmtAmount(v.totalAmount,  v.currency);
        v.overdueTotalFmt = svc.fmtAmount(v.overdueTotal, v.currency);
        v.overdueState    = fPct > 50 ? "Error" : fPct > 25 ? "Warning" : "None";
        return v;
      }).sort(function (a, b) { return b.totalAmount - a.totalAmount; });

      return {
        totalPayables:       fTotal,
        totalPayablesFmt:    this.fmtAmount(fTotal,   sCurrency),
        overduePayables:     fOverdue,
        overduePayablesFmt:  this.fmtAmount(fOverdue, sCurrency),
        overduePct:          nOverduePct,
        openItemCount:       nItems,
        overdueItemCount:    nOverdueItems,
        blockedPayments:     nBlockedCount,
        cashDiscountAtRisk:  this.fmtAmount(fCashDiscAtRisk, sCurrency),
        currency:            sCurrency,
        ageing: { notYetDue: fNotYetDue, bucket1to30: f1to30,
                  bucket31to60: f31to60,  bucket61to90: f61to90, bucketOver90: fOver90 },
        vendors: aVendors
      };
    },

    /**
     * Build AR KPIs and per-customer breakdown from raw line items.
     * Dunning level tracked per customer (not credit limit — not available in this API).
     * @private
     */
    _computeARKPIs: function (aItems) {
      var svc  = this;

      var fTotal = 0, fNotYetDue = 0, f1to30 = 0, f31to60 = 0, f61to90 = 0, fOver90 = 0;
      var nItems = 0, nOverdueItems = 0, nHighDunning = 0;
      var sCurrency = "";

      var oCustomerMap = {};

      aItems.forEach(function (r) {
        var fAmt = Math.abs(parseFloat(r.AmountInCompanyCodeCurrency || 0));
        if (!sCurrency && r.CompanyCodeCurrency) { sCurrency = r.CompanyCodeCurrency; }

        var nDaysOvr = svc._daysOverdue(r.NetDueDate);
        var sBucket  = svc._ageBucket(nDaysOvr);
        var nDL      = parseInt(r.DunningLevel || 0);

        fTotal += fAmt;
        nItems++;
        if (nDaysOvr > 0) { nOverdueItems++; }
        if (nDL >= 3)      { nHighDunning++; }

        if      (sBucket === "notYetDue") { fNotYetDue += fAmt; }
        else if (sBucket === "b1to30")    { f1to30     += fAmt; }
        else if (sBucket === "b31to60")   { f31to60    += fAmt; }
        else if (sBucket === "b61to90")   { f61to90    += fAmt; }
        else                              { fOver90    += fAmt; }

        var sCust = r.Customer || "_UNKNOWN_";
        if (!oCustomerMap[sCust]) {
          oCustomerMap[sCust] = {
            customer: sCust, customerName: r.CustomerName || sCust,
            companyCode: r.CompanyCode || "",
            currency: r.CompanyCodeCurrency || sCurrency,
            totalAmount: 0, overdueTotal: 0, openItems: 0, overdueItems: 0,
            notYetDue: 0, overdue1to30: 0, overdue31to60: 0, overdue61to90: 0, overdueOver90: 0,
            paymentTerms: r.PaymentTerms || "—",
            maxDunningLevel: 0, blockedItems: 0
          };
        }
        var c = oCustomerMap[sCust];
        c.totalAmount += fAmt;
        c.openItems++;
        if (nDaysOvr > 0) { c.overdueTotal += fAmt; c.overdueItems++; }
        if      (sBucket === "notYetDue") { c.notYetDue    += fAmt; }
        else if (sBucket === "b1to30")    { c.overdue1to30  += fAmt; }
        else if (sBucket === "b31to60")   { c.overdue31to60 += fAmt; }
        else if (sBucket === "b61to90")   { c.overdue61to90 += fAmt; }
        else                              { c.overdueOver90 += fAmt; }
        if (nDL > c.maxDunningLevel) { c.maxDunningLevel = nDL; }
        if (r.PaymentBlockingReason && r.PaymentBlockingReason !== "") { c.blockedItems++; }
      });

      var fOverdue    = f1to30 + f31to60 + f61to90 + fOver90;
      var nOverduePct = fTotal ? Math.round(fOverdue / fTotal * 100) : 0;

      var aCustomers = Object.values(oCustomerMap).map(function (c) {
        var fPct = c.totalAmount ? Math.round(c.overdueTotal / c.totalAmount * 100) : 0;
        c.overduePct       = fPct;
        c.totalAmountFmt   = svc.fmtAmount(c.totalAmount,  c.currency);
        c.overdueTotalFmt  = svc.fmtAmount(c.overdueTotal, c.currency);
        c.overdueState     = fPct > 50 ? "Error" : fPct > 25 ? "Warning" : "None";
        c.dunningText      = c.maxDunningLevel > 0 ? "Level " + c.maxDunningLevel : "—";
        c.dunningState     = c.maxDunningLevel >= 3 ? "Error"
                           : c.maxDunningLevel >= 1 ? "Warning" : "None";
        return c;
      }).sort(function (a, b) { return b.totalAmount - a.totalAmount; });

      return {
        totalReceivables:     fTotal,
        totalReceivablesFmt:  this.fmtAmount(fTotal,   sCurrency),
        overdueReceivables:   fOverdue,
        overdueReceivablesFmt:this.fmtAmount(fOverdue, sCurrency),
        overduePct:           nOverduePct,
        openItemCount:        nItems,
        overdueItemCount:     nOverdueItems,
        highDunningItems:     nHighDunning,
        currency:             sCurrency,
        ageing: { notYetDue: fNotYetDue, bucket1to30: f1to30,
                  bucket31to60: f31to60,  bucket61to90: f61to90, bucketOver90: fOver90 },
        customers: aCustomers
      };
    },

    // ═══════════════════════════════════════════════════════════════════════
    // HELPERS
    // ═══════════════════════════════════════════════════════════════════════

    /** Map days overdue to one of the 5 ageing bucket keys. */
    _ageBucket: function (nDaysOverdue) {
      if (nDaysOverdue <= 0)   { return "notYetDue"; }
      if (nDaysOverdue <= 30)  { return "b1to30";    }
      if (nDaysOverdue <= 60)  { return "b31to60";   }
      if (nDaysOverdue <= 90)  { return "b61to90";   }
      return "bOver90";
    },

    /** Days since NetDueDate. Positive = overdue, 0 or negative = future/today. */
    _daysOverdue: function (vDate) {
      if (!vDate) { return 0; }
      var oD = vDate instanceof Date ? vDate : new Date(vDate);
      return Math.floor((new Date() - oD) / 86400000);
    },

    /** Durable public version for controller use */
    daysOverdue: function (vDate) { return this._daysOverdue(vDate); },

    /** Short currency string: €1.23M, $840K, etc. */
    fmtAmount: function (v, sCur) {
      var f = parseFloat(v);
      if (isNaN(f)) { return "—"; }
      var p = sCur === "EUR" ? "€"
            : sCur === "USD" ? "$"
            : sCur === "GBP" ? "£"
            : sCur === "SAR" ? "SAR "
            : sCur === "AED" ? "AED "
            : (sCur ? sCur + " " : "");
      if (Math.abs(f) >= 1e9) { return p + (f / 1e9).toFixed(2) + "B"; }
      if (Math.abs(f) >= 1e6) { return p + (f / 1e6).toFixed(2) + "M"; }
      if (Math.abs(f) >= 1e3) { return p + (f / 1e3).toFixed(1) + "K"; }
      return p + f.toFixed(2);
    },

    /** Promisified oModel.read(). */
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
