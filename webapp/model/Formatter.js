sap.ui.define([], function () {
  "use strict";

  return {

    // ── PO Status ──────────────────────────────────────────
    poStatusText: function (status) {
      if(status==='No'){
        return "Open";
      }else{
        return "Closed";
      }
    },
    stockTypeClassification:function(stype){

       var dayName;
      switch (stype) {
        case "01":
          dayName = "Unrestricted-Use stock";
          break;
        case "02":
          dayName = "Stock in Quality Inspection";
          break;
        case "03":
          dayName = "Returns";
          break;
        case "04":
          dayName = "Stock Transfer (Storage Location)";
          break;
        case "05":
          dayName = "Stock Transfer (Plant)";
          break;
        case "06":
          dayName = "Stock in Transit";
          break;
        case "07":
          dayName = "Blocked Stock";
          break;
        case "08":
          dayName = "Restricted-Use Stock";
          break;
        case "09":
          dayName = "Tied Empties";
          break;
        case "10":
          dayName = "Valuated Goods Receipt Blocked Stock";
          break;
        default:
          dayName = "not stock relevant";
      }

       return dayName;

    },
    poStatusState: function (status) {
       if(status==='No'){
        return "None";
      }else{
        return "Success";
      }
    },
    overdueLabel: function (vDate, sStatus) {
      if (sStatus === "C") { return "—"; }
      if (!vDate) { return "—"; }
      var oD = vDate instanceof Date ? vDate : new Date(vDate);
      var n  = Math.floor((new Date() - oD) / 86400000);
      if (n > 0)  { return "+" + n + "d late"; }
      if (n === 0){ return "Due today"; }
      return Math.abs(n) + "d left";
    },
    overdueState: function (vDate, sStatus) {
      if (sStatus === "C" || !vDate) { return "None"; }
      var oD = vDate instanceof Date ? vDate : new Date(vDate);
      return oD < new Date() ? "Error" : "None";
    },

    // ── SO Status ──────────────────────────────────────────
    soStatusText: function (s) {
      return { "": "Open", "A": "In Process", "B": "Partially", "C": "Completed" }[s] || s || "—";
    },
    soStatusState: function (s) {
      return { "": "None", "A": "None", "B": "Warning", "C": "Success" }[s] || "None";
    },
    deliveryStatusText: function (s) {
      return { "": "Not Started", "A": "Not Delivered", "B": "Partial", "C": "Delivered" }[s] || s || "—";
    },
    deliveryStatusState: function (s) {
      return { "": "None", "A": "Error", "B": "Warning", "C": "Success" }[s] || "None";
    },
    blockState: function (s) { return (s && s !== "") ? "Error" : "None"; },
    blockText:  function (s) { return (s && s !== "") ? "Blocked (" + s + ")" : "—"; },

    // ── Billing ────────────────────────────────────────────
    billingTypeText: function (s) {
      return { "F1":"Invoice (DP)","F2":"Invoice","G2":"Credit Memo","L2":"Debit Memo","RE":"Returns" }[s] || s || "—";
    },
    billingTypeState: function (s) {
      return (s === "G2" || s === "RE") ? "Error" : (s === "F2" || s === "F1") ? "Success" : "None";
    },

    // ── Supplier ───────────────────────────────────────────
    supplierBlockText: function (bFI, bPur) {
      if (bFI && bPur) { return "FI + MM Blocked"; }
      if (bFI)         { return "FI Blocked"; }
      if (bPur)        { return "Purchasing Blocked"; }
      return "Active";
    },
    supplierBlockState: function (bFI, bPur) {
      return (bFI || bPur) ? "Error" : "Success";
    },

    // ── Amount / Number ────────────────────────────────────
    formatShortAmount: function (v, sCur) {
      var f = parseFloat(v);
      if (isNaN(f)) { return "—"; }
      var p = sCur === "EUR" ? "€" : sCur === "USD" ? "$" : (sCur || "");
      if (Math.abs(f) >= 1e9) { return p + (f / 1e9).toFixed(2) + "B"; }
      if (Math.abs(f) >= 1e6) { return p + (f / 1e6).toFixed(2) + "M"; }
      if (Math.abs(f) >= 1e3) { return p + (f / 1e3).toFixed(1) + "K"; }
      return p + f.toFixed(2);
    },
    formatPercent: function (v) {
      var f = parseFloat(v);
      return isNaN(f) ? "—" : Math.round(f) + "%";
    },
    percentState: function (v, threshold) {
      var f = parseFloat(v), t = parseFloat(threshold) || 90;
      if (isNaN(f)) { return "None"; }
      return f >= t ? "Success" : f >= t * 0.9 ? "Warning" : "Error";
    },

    // ── Date ───────────────────────────────────────────────
    relativeDays: function (vDate) {
      if (!vDate) { return "—"; }
      var oD = vDate instanceof Date ? vDate : new Date(vDate);
      var n  = Math.round((oD - new Date()) / 86400000);
      if (n === 0)  { return "Today"; }
      if (n === -1) { return "Yesterday"; }
      if (n === 1)  { return "Tomorrow"; }
      return n < 0 ? Math.abs(n) + "d ago" : "In " + n + "d";
    },
    dueDateState: function (vDate, nWarn) {
      if (!vDate) { return "None"; }
      var oD = vDate instanceof Date ? vDate : new Date(vDate);
      var n  = Math.round((oD - new Date()) / 86400000);
      var w  = typeof nWarn === "number" ? nWarn : 7;
      return n < 0 ? "Error" : n <= w ? "Warning" : "None";
    },

    // ── Logistics ──────────────────────────────────────────
    delayText: function (nDays) {
      var n = parseInt(nDays) || 0;
      return n > 0 ? "+" + n + "d" : "On Time";
    },
    delayState: function (nDays) {
      var n = parseInt(nDays) || 0;
      return n > 7 ? "Error" : n > 0 ? "Warning" : "Success";
    },
    modeIcon: function (sMode) {
      var m = (sMode || "").toUpperCase();
      return m === "AIR" ? "sap-icon://flight" : "sap-icon://shipping-status";
    },

    // ── Visibility helpers ─────────────────────────────────
    not:       function (b) { return !b; },
    hasItems:  function (a) { return Array.isArray(a) && a.length > 0; },
    isNotEmpty:function (s) { return !!(s && s !== "—" && s !== ""); },

    // ── Alert helpers ──────────────────────────────────────
    alertPriorityType: function (s) {
      return { "High": "Error", "Medium": "Warning", "Low": "Information" }[s] || "None";
    }
  };
});
