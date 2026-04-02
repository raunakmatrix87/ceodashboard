/**
 * Inventory.controller.js
 * com.company.ceodashboard.controller.Inventory
 * ─────────────────────────────────────────────────────────────────────────────
 * Drives the Inventory tab:
 *   - Current stock dashboard (unrestricted, blocked, in-transit, quality)
 *   - Days-of-cover risk scoring with reorder point comparison
 *   - Historical consumption analysis (30d, 90d, 12-month)
 *   - Monthly trend microchart data
 *   - Critical / at-risk material alerts → pushed to shared Alerts panel
 *   - Plant and material group filter bar
 *   - Material detail dialog with full consumption trend
 * ─────────────────────────────────────────────────────────────────────────────
 */
sap.ui.define([
  "./BaseController",
  "sap/ui/model/json/JSONModel",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "com/company/ceodashboard/service/InventoryService"
], function (BaseController, JSONModel, Filter, FilterOperator,
             MessageBox, MessageToast, InventoryService) {
  "use strict";

  return BaseController.extend("com.company.ceodashboard.controller.Inventory", {

    // ── Lifecycle ─────────────────────────────────────────────────────────

    onInit: function () {
      this.getRouter().getRoute("inventory")
        .attachPatternMatched(this._load, this);

      // Local model for this page only
      this._oInvModel = new JSONModel({
        busy:           false,
        materials:      [],
        atRisk:         [],
        outOfStock:     [],
        summary:        { totalMaterials: 0, critical: 0, atRisk: 0, healthy: 0,
                          avgDaysOfCover: null, portfolioTrend: [] },
        selectedPlant:  "",
        minCoverAlert:  30,
        selectedMaterial: null,
        detailTrend:    []
      });
      this.getView().setModel(this._oInvModel, "inv");
    },

    // ── Data load ─────────────────────────────────────────────────────────

    _load: function () {
      var that   = this;
      var oUI    = this.getUIModel();
      var oSvc   = this._getInvService();

     // this._oInvModel.setProperty("/busy", true);
      //this.setBusy(true);

      var sPlant    = this._oInvModel.getProperty("/selectedPlant") || undefined;
      var nMinCover = this._oInvModel.getProperty("/minCoverAlert") || 30;

      // oSvc.loadInventoryAnalytics({ plant: sPlant, minDaysOfCoverAlert: nMinCover })
      //   .then(function (oResult) {
      //     that._oInvModel.setProperty("/materials",  oResult.materials  || []);
      //     that._oInvModel.setProperty("/atRisk",     oResult.atRisk     || []);
      //     that._oInvModel.setProperty("/outOfStock", oResult.outOfStock || []);
      //     that._oInvModel.setProperty("/summary",    oResult.summary    || {});

      //     // Push critical/at-risk alerts into the shared alert panel
      //     var aAlerts = [];
      //     if (oResult.summary.critical > 0) {
      //       aAlerts.push(that.buildAlert("High", "MM-INV",
      //         oResult.summary.critical + " Materials Critical or Out of Stock",
      //         (oResult.outOfStock || []).slice(0, 3)
      //           .map(function (m) { return m.material + " (" + m.daysOfCoverTxt + ")"; })
      //           .join(", ") +
      //         (oResult.summary.critical > 3
      //           ? " +" + (oResult.summary.critical - 3) + " more" : ""),
      //         "Inventory"));
      //     }
      //     if (oResult.summary.atRisk > 0) {
      //       aAlerts.push(that.buildAlert("Medium", "MM-INV",
      //         oResult.summary.atRisk + " Materials Below " + nMinCover + "-Day Cover Threshold",
      //         "Review reorder status. Average portfolio cover: " +
      //         (oResult.summary.avgDaysOfCover !== null
      //           ? oResult.summary.avgDaysOfCover + " days" : "N/A"),
      //         "Inventory"));
      //     }
      //     if (aAlerts.length) { that.pushAlerts(aAlerts); }

      //     // Update overview KPI tile
      //     oUI.setProperty("/data/kpis/inventoryCritical", String(oResult.summary.critical));
      //     oUI.setProperty("/data/kpis/inventoryAtRisk",   String(oResult.summary.atRisk));
      //     oUI.setProperty("/data/kpis/avgDaysOfCover",
      //       oResult.summary.avgDaysOfCover !== null
      //         ? oResult.summary.avgDaysOfCover + "d" : "—");

      //     that.setLastRefresh();
      //   })
      //   .catch(function (e) { that.handleError(e, "Inventory"); })
      //   .finally(function () {
      //     that._oInvModel.setProperty("/busy", false);
      //     that.setBusy(false);
      //   });
    },

    // ── Filter bar ────────────────────────────────────────────────────────

    onPlantChange: function (oEvent) {
      var sKey = oEvent.getParameter("selectedItem")
                   ? oEvent.getParameter("selectedItem").getKey()
                   : "";
      this._oInvModel.setProperty("/selectedPlant", sKey);
      this._load();
    },

    onCoverThresholdChange: function (oEvent) {
      var n = parseInt(oEvent.getParameter("value") || 30);
      this._oInvModel.setProperty("/minCoverAlert", isNaN(n) ? 30 : n);
    },

    onApplyFilter: function () { this._load(); },

    // ── Material table filter ─────────────────────────────────────────────

    onStockStatusFilter: function (oEvent) {
      var sKey     = oEvent.getParameter("item").getKey();
      var oBinding = this.byId("tableMaterials") &&
                     this.byId("tableMaterials").getBinding("items");
      if (!oBinding) { return; }
      var aF = [];
      if (sKey === "CRITICAL")  { aF.push(new Filter("critical", FilterOperator.EQ, true)); }
      if (sKey === "ATRISK")    { aF.push(new Filter("atRisk",   FilterOperator.EQ, true)); }
      if (sKey === "HEALTHY")   {
        aF.push(new Filter("atRisk",   FilterOperator.EQ, false));
        aF.push(new Filter("critical", FilterOperator.EQ, false));
      }
      oBinding.filter(aF);
    },

    onMaterialSearch: function (oEvent) {
      var sQ       = oEvent.getParameter("query") || oEvent.getParameter("newValue") || "";
      var oBinding = this.byId("tableMaterials") &&
                     this.byId("tableMaterials").getBinding("items");
      if (!oBinding) { return; }
      if (!sQ) { oBinding.filter([]); return; }
      oBinding.filter([new Filter({
        filters: [
          new Filter("Material", FilterOperator.Contains, sQ),
          new Filter("Plant",    FilterOperator.Contains, sQ)
        ],
        and: false
      })]);
    },

    // ── Material detail dialog ────────────────────────────────────────────

    onMaterialPress: function (oEvent) {
      var oCtx  = oEvent.getParameter("listItem")
                    ? oEvent.getParameter("listItem").getBindingContext("inventory")
                    : oEvent.getSource().getBindingContext("inventory");
      if (!oCtx) { return; }
      var oMat = oCtx.getObject();
      this._oInvModel.setProperty("/selectedMaterial", oMat);
      this._oInvModel.setProperty("/detailTrend", oMat.monthlyTrend || []);

      if (!this._oDetailDialog) {
        this._oDetailDialog = sap.ui.xmlfragment(
          "com.company.ceodashboard.view.InventoryDetailDialog",
          this
        );
        this.getView().addDependent(this._oDetailDialog);
        this._oDetailDialog.setModel(this._oInvModel, "inv");
      }
      this._oDetailDialog.open();
    },

    onCloseDetail: function () {
      if (this._oDetailDialog) { this._oDetailDialog.close(); }
    },

    // ── Export ────────────────────────────────────────────────────────────

    onExportInventory: function () {
      var aData = this._oInvModel.getProperty("/materials") || [];
      if (!aData.length) { MessageToast.show("No data to export."); return; }

      sap.ui.require(["sap/ui/export/Spreadsheet"], function (Spreadsheet) {
        var oSheet = new Spreadsheet({
          workbook: {
            columns: [
              { label: "Material",            property: "material"          },
              { label: "Plant",               property: "plant"             },
              { label: "Unrestricted Stock",  property: "unrestricted",    type: "Number" },
              { label: "Blocked Stock",       property: "blocked",         type: "Number" },
              { label: "In Transit",          property: "inTransit",       type: "Number" },
              { label: "Open Inbound (POs)",  property: "openInbound",     type: "Number" },
              { label: "Reorder Point",       property: "reorderPoint",    type: "Number" },
              { label: "Safety Stock",        property: "safetyStock",     type: "Number" },
              { label: "Avg Daily (30d)",     property: "avgDaily30",      type: "Number" },
              { label: "Avg Daily (90d)",     property: "avgDaily90",      type: "Number" },
              { label: "Days of Cover",       property: "daysOfCover",     type: "Number" },
              { label: "Projected Cover",     property: "projectedCover",  type: "Number" },
              { label: "Status",              property: "stockStatusText"  },
              { label: "Base Unit",           property: "baseUnit"         }
            ]
          },
          dataSource:  { type: "JSONModel", data: { path: "/materials", model: "inv" } },
          worker:      false,
          fileName:    "InventoryAnalysis_" + new Date().toISOString().slice(0, 10) + ".xlsx"
        });
        oSheet.build().then(function () { oSheet.destroy(); });
      });
    },

    // ── Service accessor ──────────────────────────────────────────────────

    _getInvService: function () {
      if (!this._oInvSvc) {
        this._oInvSvc = new InventoryService(this.getOwnerComponent());
      }
      return this._oInvSvc;
    }
  });
});
