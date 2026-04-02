sap.ui.define([
  "./BaseController",
  "sap/ui/model/json/JSONModel",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/m/MessageBox"
], function (BaseController, JSONModel, Filter, FilterOperator, MessageBox) {
  "use strict";

  return BaseController.extend("com.company.ceodashboard.controller.Logistics", {

    onInit: function () {
      this.getRouter().getRoute("logistics").attachPatternMatched(this._load, this);
      this._oTrackModel = new JSONModel({ events: [], shipment: {} });
    },

    _load: function () {
      var that   = this;
      var oUI    = this.getUIModel();
      var oTrack = this.getTrackCargoService();
      this.setBusy(true);

      Promise.all([
        oTrack.getCombinedOverview(),
        oTrack.getDelayAnalytics()
      ]).then(function (aR) {
        var oOvr  = aR[0];
        var oAna  = aR[1];
        var fOTR  = oAna.onTimeRate || 100;

        oUI.setProperty("/logisticsKpis", {
          totalShipments:  String(oOvr.totalShipments || 0),
          delayed:         String(oAna.delayed || 0),
          onTimeRate:      fOTR + "%",
          avgDelayDays:    (oAna.avgDelayDays || 0) + "d",
          onTimeRateState: fOTR >= 90 ? "Good" : fOTR >= 75 ? "Critical" : "Error",
          seaTotal:        String(oOvr.seaTotal || 0),
          airTotal:        String(oOvr.airTotal || 0)
        });

        oUI.setProperty("/carrierBreakdown",    oAna.carrierBreakdown || []);
        oUI.setProperty("/laneBreakdown",       oAna.laneBreakdown    || []);
        oUI.setProperty("/delayedShipmentList", oAna.recentDelays     || []);

        that.setLastRefresh();

        // Push delay alerts
        var aAlerts = [];
        (oAna.carrierBreakdown || []).forEach(function (c) {
          if (c.delayRate > 30) {
            aAlerts.push(that.buildAlert("Medium", "Logistics",
              c.carrier + " Delay Rate " + c.delayRate + "%",
              c.delayed + " of " + c.total + " shipments delayed. Consider carrier review.",
              "Logistics"));
          }
        });
        if (aAlerts.length) { that.pushAlerts(aAlerts); }

      }).catch(function (e) {
        that.handleError(e, "Logistics — TrackCargo API");
        oUI.setProperty("/logisticsKpis", {
          totalShipments: "N/A", delayed: "N/A",
          onTimeRate: "N/A", avgDelayDays: "N/A",
          onTimeRateState: "None"
        });
      }).finally(function () {
        that.setBusy(false);
      });
    },

    // ── Filter table by mode ──────────────────────────────
    onModeFilterSelect: function (oEvent) {
      var sKey     = oEvent.getParameter("item").getKey();
      var oBinding = this.byId("tableDelayedShipments") &&
                     this.byId("tableDelayedShipments").getBinding("items");
      if (!oBinding) { return; }
      var aF = [];
      if (sKey === "SEA") { aF.push(new Filter("mode", FilterOperator.EQ, "SEA")); }
      if (sKey === "AIR") { aF.push(new Filter("mode", FilterOperator.EQ, "AIR")); }
      oBinding.filter(aF);
    },

    // ── Row press: live tracking dialog ──────────────────
    onShipmentPress: function (oEvent) {
      var that   = this;
      var oCtx   = oEvent.getParameter("listItem")
                    ? oEvent.getParameter("listItem").getBindingContext("ui")
                    : oEvent.getSource().getBindingContext("ui");
      if (!oCtx) { return; }
      var oItem  = oCtx.getObject();

      if (!this._oTrackDialog) {
        this._oTrackDialog = sap.ui.xmlfragment(
          "com.company.ceodashboard.view.TrackingDialog",
          this
        );
        this.getView().addDependent(this._oTrackDialog);
      }

      this._oTrackModel.setData({ events: [], shipment: oItem, busy: true });
      this._oTrackDialog.setModel(this._oTrackModel, "track");
      this._oTrackDialog.open();

      this.getTrackCargoService().getOrderTracking(oItem.orderId)
        .then(function (oData) {
          var aEvents = oData.events || [];
          that._oTrackModel.setProperty("/events", aEvents);
        })
        .catch(function (e) {
          that._oTrackModel.setProperty("/events", []);
          sap.m.MessageToast.show("Could not load tracking events: " + e.message);
        })
        .finally(function () {
          that._oTrackModel.setProperty("/busy", false);
        });
    },

    onCloseTracking: function () {
      if (this._oTrackDialog) { this._oTrackDialog.close(); }
    },

    // ── Track New Shipment dialog ─────────────────────────
    onTrackNew: function () {
      if (!this._oNewDialog) {
        this._oNewDialog = sap.ui.xmlfragment(
          "com.company.ceodashboard.view.TrackNewDialog",
          this
        );
        this.getView().addDependent(this._oNewDialog);
        this._oNewDialog.setModel(new JSONModel({
          type: "sea", trackingNumber: "", carrier: "", reference: ""
        }), "newShipment");
      }
      this._oNewDialog.open();
    },

    onConfirmTrackNew: function () {
      var that   = this;
      var oModel = this._oNewDialog.getModel("newShipment");
      var oData  = oModel.getData();

      if (!oData.trackingNumber || !oData.carrier) {
        sap.m.MessageToast.show("Tracking number and carrier are required.");
        return;
      }

      this.getTrackCargoService().createOrder(oData)
        .then(function (r) {
          sap.m.MessageToast.show("Tracking order " + (r.orderId || "") + " created.");
          that._oNewDialog.close();
          that._load();
        })
        .catch(function (e) {
          sap.m.MessageBox.error("Failed to create tracking order: " + e.message);
        });
    },

    onCancelTrackNew: function () {
      if (this._oNewDialog) { this._oNewDialog.close(); }
    }
  });
});
