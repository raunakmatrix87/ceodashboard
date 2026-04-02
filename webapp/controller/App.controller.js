sap.ui.define([
  "./BaseController",
  "sap/ui/model/json/JSONModel"
], function (BaseController, JSONModel) {
  "use strict";

  return BaseController.extend("com.company.ceodashboard.controller.App", {

    onInit: function () {
      var oShell = new JSONModel({
        selectedKey: "overview",
        sideExpanded: true,
        title: "S/4HANA Control Tower",
        subtitle: "CEO Executive View"
      });
      this.getView().setModel(oShell, "shell");
      this._startClock();

      this.getRouter().attachRouteMatched(this._onRouteMatched, this);
    },

    _onRouteMatched: function (oEvent) {
      var sRoute = oEvent.getParameter("name");
      this.getView().getModel("shell").setProperty("/selectedKey", sRoute || "overview");
    },

    _startClock: function () {
      var that = this;
      var tick = function () {
        var d = new Date();
        var pad = function (v) { return String(v).padStart(2, "0"); };
        var sTime = pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
        that.getView().getModel("shell").setProperty("/clock", sTime);
      };
      tick();
      setInterval(tick, 1000);
    },

    onNavSelect: function (oEvent) {
      var sKey = oEvent.getParameter("item").getKey();
      this.navTo(sKey);
    },

    onPressRefresh: function () {
      var sKey = this.getView().getModel("shell").getProperty("/selectedKey");
      this.getRouter().navTo(sKey, {}, true);
      sap.m.MessageToast.show("Refreshing data from S/4HANA…");
    },

    onPressAlerts: function () {
      this.navTo("alerts");
    }
  });
});
