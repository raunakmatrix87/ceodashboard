sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/routing/History",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "../service/ODataService",
  "com/company/ceodashboard/service/TrackCargoService",
  "com/company/ceodashboard/model/Formatter"
], function (Controller, History, MessageBox, MessageToast,
             ODataService, TrackCargoService, Formatter) {
  "use strict";

  return Controller.extend("com.company.ceodashboard.controller.BaseController", {

    Formatter: Formatter,

    onInit: function () {},

    // ── Model helpers ─────────────────────────────────────────────
    getModel:    function (s) { return this.getOwnerComponent().getModel(s); },
    getUIModel:  function ()  { return this.getModel("ui"); },

    setUIProperty: function (sPath, vValue) {
      this.getUIModel().setProperty(sPath, vValue);
    },

    // ── Service access (lazy, shared via component) ────────────────
    getODataService: function () {
      if (!this._oDataSvc) {
        this._oDataSvc = new ODataService(this.getOwnerComponent());
      }
      return this._oDataSvc;
    },

    getTrackCargoService: function () {
      if (!this._trackSvc) {
        this._trackSvc = new TrackCargoService();
      }
      return this._trackSvc;
    },

    // ── Router ────────────────────────────────────────────────────
    getRouter: function () {
      return this.getOwnerComponent().getRouter();
    },

    navTo: function (sRoute, oParams) {
      this.getRouter().navTo(sRoute, oParams || {});
    },

    // ── Busy handling ─────────────────────────────────────────────
    setBusy: function (b) { this.setUIProperty("/busy", b); },

    // ── Error handling ────────────────────────────────────────────
    handleError: function (oErr, sContext) {
      var sMsg = oErr && oErr.message ? oErr.message : "An error occurred";
      jQuery.sap.log.error("[" + (sContext || "Controller") + "] " + sMsg);
      MessageToast.show("Data load error — " + sMsg.slice(0, 80));
    },

    // ── Refresh timestamp ─────────────────────────────────────────
    setLastRefresh: function () {
      var n = new Date();
      var pad = function (v) { return String(v).padStart(2, "0"); };
      this.setUIProperty("/lastRefresh",
        pad(n.getHours()) + ":" + pad(n.getMinutes()) + ":" + pad(n.getSeconds()));
    },

    // ── Alert builder ─────────────────────────────────────────────
    buildAlert: function (sPriority, sModule, sTitle, sDescription, sCategory) {
      return {
        id:           "ALT_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        priority:     sPriority,
        priorityType: sPriority === "High"   ? "Error"
                    : sPriority === "Medium" ? "Warning" : "Information",
        icon:         sPriority === "High"   ? "sap-icon://alert"
                    : sPriority === "Medium" ? "sap-icon://warning2"
                    : "sap-icon://message-information",
        module:       sModule,
        title:        sTitle,
        description:  sDescription,
        category:     sCategory || sModule,
        time:         new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      };
    },

    pushAlerts: function (aNew) {
      var oUI    = this.getUIModel();
      var aCurr  = oUI.getProperty("/alerts") || [];
      var aFinal = aNew.concat(aCurr).slice(0, 50);
      oUI.setProperty("/alerts", aFinal);

      var nH = aFinal.filter(function (a) { return a.priority === "High";   }).length;
      var nM = aFinal.filter(function (a) { return a.priority === "Medium"; }).length;
      oUI.setProperty("/alertSummary", { high: nH, medium: nM, low: aFinal.length - nH - nM });
      oUI.setProperty("/alertCount", aFinal.length);
    }
  });
});
