package id.sinyallock.rfmanager;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.MacAddress;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiConfiguration;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.net.wifi.WifiNetworkSpecifier;
import android.net.wifi.WifiNetworkSuggestion;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.telephony.CellIdentityGsm;
import android.telephony.CellIdentityLte;
import android.telephony.CellIdentityNr;
import android.telephony.CellIdentityWcdma;
import android.telephony.CellInfo;
import android.telephony.CellInfoGsm;
import android.telephony.CellInfoLte;
import android.telephony.CellInfoNr;
import android.telephony.CellInfoWcdma;
import android.telephony.CellSignalStrengthGsm;
import android.telephony.CellSignalStrengthLte;
import android.telephony.CellSignalStrengthNr;
import android.telephony.CellSignalStrengthWcdma;
import android.telephony.PhoneStateListener;
import android.telephony.ServiceState;
import android.telephony.SignalStrength;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
import android.telephony.TelephonyCallback;
import android.telephony.TelephonyDisplayInfo;
import android.telephony.TelephonyManager;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import androidx.core.app.ActivityCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "RadioMonitor",
    permissions = {
        @Permission(
            alias = "radio",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION,
                Manifest.permission.READ_PHONE_STATE
            }
        )
    }
)
public class RadioMonitorPlugin extends Plugin {

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile String latestOverrideNetworkType = "NONE";
    private volatile SignalStrength latestSignalStrength = null;
    private volatile int registeredCallbackSubId = -1;
    private TelephonyManager registeredCallbackTm = null;
    private Object activeTelephonyCallback = null;
    private PhoneStateListener legacyPhoneStateListener = null;
    private ConnectivityManager.NetworkCallback activeWifiNetworkCallback = null;

    private boolean hasRadioPermissions() {
        Context ctx = getContext();
        boolean hasFine =
            ActivityCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED;
        boolean hasPhone =
            ActivityCompat.checkSelfPermission(ctx, Manifest.permission.READ_PHONE_STATE) ==
            PackageManager.PERMISSION_GRANTED;
        return hasFine && hasPhone;
    }

    @PluginMethod
    public void checkRadioPermissions(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasRadioPermissions());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestRadioPermissions(PluginCall call) {
        if (hasRadioPermissions()) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("radio", call, "radioPermissionsCallback");
    }

    @PermissionCallback
    private void radioPermissionsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        boolean granted =
            getPermissionState("radio") == PermissionState.GRANTED || hasRadioPermissions();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @SuppressLint("MissingPermission")
    @SuppressWarnings("deprecation")
    private synchronized void ensureTelephonyCallbacks(TelephonyManager tm, int subId) {
        if (
            registeredCallbackSubId == subId &&
            (activeTelephonyCallback != null || legacyPhoneStateListener != null)
        ) {
            return;
        }
        unregisterTelephonyCallbacks();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                RadioStateCallbackS cb = new RadioStateCallbackS();
                tm.registerTelephonyCallback(executor, cb);
                activeTelephonyCallback = cb;
                registeredCallbackTm = tm;
                registeredCallbackSubId = subId;
            } catch (Exception ignored) {
                // Device OEM may restrict callback; direct tm.getSignalStrength() fallback handles it
            }
            return;
        }

        // Android 8 - 11 (API 26-30): register PhoneStateListener on Main Looper for live SignalStrength push
        final TelephonyManager targetTm = tm;
        final int targetSub = subId;
        mainHandler.post(() -> {
            synchronized (RadioMonitorPlugin.this) {
                try {
                    PhoneStateListener listener = new PhoneStateListener() {
                        @Override
                        public void onSignalStrengthsChanged(SignalStrength signalStrength) {
                            latestSignalStrength = signalStrength;
                        }
                    };
                    targetTm.listen(listener, PhoneStateListener.LISTEN_SIGNAL_STRENGTHS);
                    legacyPhoneStateListener = listener;
                    registeredCallbackTm = targetTm;
                    registeredCallbackSubId = targetSub;
                } catch (Exception ignored) {}
            }
        });
    }

    @SuppressWarnings("deprecation")
    private synchronized void unregisterTelephonyCallbacks() {
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            registeredCallbackTm != null &&
            activeTelephonyCallback instanceof TelephonyCallback
        ) {
            try {
                registeredCallbackTm.unregisterTelephonyCallback(
                    (TelephonyCallback) activeTelephonyCallback
                );
            } catch (Exception ignored) {}
        }
        if (registeredCallbackTm != null && legacyPhoneStateListener != null) {
            try {
                registeredCallbackTm.listen(legacyPhoneStateListener, PhoneStateListener.LISTEN_NONE);
            } catch (Exception ignored) {}
        }
        activeTelephonyCallback = null;
        legacyPhoneStateListener = null;
        registeredCallbackTm = null;
        registeredCallbackSubId = -1;
        latestOverrideNetworkType = "NONE";
        latestSignalStrength = null;
    }

    @Override
    protected void handleOnDestroy() {
        unregisterTelephonyCallbacks();
        releaseActiveWifiBinding();
        super.handleOnDestroy();
    }

    @RequiresApi(api = Build.VERSION_CODES.S)
    private class RadioStateCallbackS
        extends TelephonyCallback
        implements TelephonyCallback.DisplayInfoListener, TelephonyCallback.SignalStrengthsListener {

        @Override
        public void onDisplayInfoChanged(@NonNull TelephonyDisplayInfo displayInfo) {
            int overrideType = displayInfo.getOverrideNetworkType();
            switch (overrideType) {
                case TelephonyDisplayInfo.OVERRIDE_NETWORK_TYPE_LTE_CA:
                    latestOverrideNetworkType = "LTE_CA";
                    break;
                case TelephonyDisplayInfo.OVERRIDE_NETWORK_TYPE_LTE_ADVANCED_PRO:
                    latestOverrideNetworkType = "LTE_ADV_PRO";
                    break;
                case TelephonyDisplayInfo.OVERRIDE_NETWORK_TYPE_NR_NSA:
                    latestOverrideNetworkType = "NR_NSA";
                    break;
                case TelephonyDisplayInfo.OVERRIDE_NETWORK_TYPE_NR_ADVANCED:
                    latestOverrideNetworkType = "NR_ADVANCED";
                    break;
                default:
                    latestOverrideNetworkType = "NONE";
                    break;
            }
        }

        @Override
        public void onSignalStrengthsChanged(@NonNull SignalStrength signalStrength) {
            latestSignalStrength = signalStrength;
        }
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void getRadioSnapshot(PluginCall call) {
        if (!hasRadioPermissions()) {
            JSObject ret = new JSObject();
            ret.put("granted", false);
            ret.put("timestampMs", System.currentTimeMillis());
            call.resolve(ret);
            return;
        }

        int requestedSimSlot = call.getInt("simSlot", 1); // 1 or 2
        boolean includeRootDumpsys = Boolean.TRUE.equals(call.getBoolean("includeRootDumpsys", false));

        Context ctx = getContext();
        TelephonyManager baseTm =
            (TelephonyManager) ctx.getSystemService(Context.TELEPHONY_SERVICE);
        SubscriptionManager subMgr =
            (SubscriptionManager) ctx.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE);

        if (baseTm == null) {
            call.reject("TelephonyManager tidak tersedia pada perangkat ini.");
            return;
        }

        JSArray simsArray = new JSArray();
        int targetSubId = SubscriptionManager.getDefaultDataSubscriptionId();
        int resolvedSimSlot = requestedSimSlot;
        String fallbackCarrierName = "";
        String fallbackPlmn = "";

        if (subMgr != null) {
            try {
                List<SubscriptionInfo> subList = subMgr.getActiveSubscriptionInfoList();
                if (subList != null) {
                    int matchedSubId = -1;
                    for (SubscriptionInfo info : subList) {
                        JSObject simObj = new JSObject();
                        int slotIdx = info.getSimSlotIndex();
                        String cName =
                            info.getCarrierName() != null ? info.getCarrierName().toString() : "";
                        String dName =
                            info.getDisplayName() != null ? info.getDisplayName().toString() : "";
                        String mcc = "";
                        String mnc = "";
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            mcc = info.getMccString() != null ? info.getMccString() : "";
                            mnc = info.getMncString() != null ? info.getMncString() : "";
                        } else {
                            mcc = String.valueOf(info.getMcc());
                            mnc = String.format(Locale.US, "%02d", info.getMnc());
                        }

                        simObj.put("subscriptionId", info.getSubscriptionId());
                        simObj.put("simSlotIndex", slotIdx);
                        simObj.put("carrierName", cName);
                        simObj.put("displayName", dName);
                        simObj.put("mcc", mcc);
                        simObj.put("mnc", mnc);
                        simsArray.put(simObj);

                        if (slotIdx == (requestedSimSlot - 1)) {
                            matchedSubId = info.getSubscriptionId();
                            fallbackCarrierName = cName;
                            fallbackPlmn = mcc + mnc;
                        }
                    }
                    if (matchedSubId != -1) {
                        targetSubId = matchedSubId;
                    } else if (!subList.isEmpty()) {
                        SubscriptionInfo first = subList.get(0);
                        targetSubId = first.getSubscriptionId();
                        resolvedSimSlot = first.getSimSlotIndex() + 1;
                        fallbackCarrierName =
                            first.getCarrierName() != null
                                ? first.getCarrierName().toString()
                                : "";
                    }
                }
            } catch (Exception ignored) {}
        }

        TelephonyManager tm = baseTm;
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.N &&
            targetSubId != SubscriptionManager.INVALID_SUBSCRIPTION_ID
        ) {
            try {
                tm = baseTm.createForSubscriptionId(targetSubId);
            } catch (Exception ignored) {}
        }

        ensureTelephonyCallbacks(tm, targetSubId);

        final TelephonyManager finalTm = tm;
        final int finalSubId = targetSubId;
        final int finalSimSlot = resolvedSimSlot;
        final String finalFallbackCarrier = fallbackCarrierName;
        final String finalFallbackPlmn = fallbackPlmn;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                finalTm.requestCellInfoUpdate(
                    executor,
                    new TelephonyManager.CellInfoCallback() {
                        @Override
                        public void onCellInfo(@NonNull List<CellInfo> cellInfo) {
                            resolveSnapshot(
                                call,
                                finalTm,
                                cellInfo,
                                simsArray,
                                finalSubId,
                                finalSimSlot,
                                finalFallbackCarrier,
                                finalFallbackPlmn,
                                includeRootDumpsys
                            );
                        }

                        @Override
                        public void onError(int errorCode, Throwable detail) {
                            List<CellInfo> cached = safeGetAllCellInfo(finalTm);
                            resolveSnapshot(
                                call,
                                finalTm,
                                cached,
                                simsArray,
                                finalSubId,
                                finalSimSlot,
                                finalFallbackCarrier,
                                finalFallbackPlmn,
                                includeRootDumpsys
                            );
                        }
                    }
                );
                return;
            } catch (Exception ignored) {
                // Fall back to synchronous getAllCellInfo()
            }
        }

        executor.execute(() -> {
            List<CellInfo> cached = safeGetAllCellInfo(finalTm);
            resolveSnapshot(
                call,
                finalTm,
                cached,
                simsArray,
                finalSubId,
                finalSimSlot,
                finalFallbackCarrier,
                finalFallbackPlmn,
                includeRootDumpsys
            );
        });
    }

    @SuppressLint("MissingPermission")
    private List<CellInfo> safeGetAllCellInfo(TelephonyManager tm) {
        try {
            return tm.getAllCellInfo();
        } catch (Exception e) {
            return null;
        }
    }

    @SuppressLint("MissingPermission")
    private void resolveSnapshot(
        PluginCall call,
        TelephonyManager tm,
        List<CellInfo> cellInfoList,
        JSArray simsArray,
        int activeSubId,
        int simSlot,
        String fallbackCarrierName,
        String fallbackPlmn,
        boolean includeRootDumpsys
    ) {
        JSObject ret = new JSObject();
        ret.put("granted", true);
        ret.put("activeSubId", activeSubId);
        ret.put("simSlot", simSlot);
        ret.put("sims", simsArray);
        ret.put("timestampMs", System.currentTimeMillis());

        String opName = "";
        String opNumeric = "";
        try {
            opName = tm.getNetworkOperatorName();
            opNumeric = tm.getNetworkOperator();
        } catch (Exception ignored) {}

        if (opName == null || opName.trim().isEmpty()) {
            opName = fallbackCarrierName;
        }
        if (opNumeric == null || opNumeric.trim().isEmpty()) {
            opNumeric = fallbackPlmn;
        }
        ret.put("operatorName", opName != null ? opName : "");
        ret.put("networkOperatorNumeric", opNumeric != null ? opNumeric : "");

        int dataNetType = TelephonyManager.NETWORK_TYPE_UNKNOWN;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                dataNetType = tm.getDataNetworkType();
            } else {
                dataNetType = tm.getNetworkType();
            }
        } catch (Exception ignored) {}
        ret.put("dataNetworkType", networkTypeToString(dataNetType));
        ret.put("overrideNetworkType", latestOverrideNetworkType);

        // Read ServiceState for REAL cellBandwidths, CA flag, and NR state
        JSArray bwArray = new JSArray();
        boolean usingCa = false;
        String nrState = "NONE";
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ServiceState ss = tm.getServiceState();
                if (ss != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        int[] bws = ss.getCellBandwidths();
                        if (bws != null) {
                            for (int bw : bws) {
                                bwArray.put(bw);
                            }
                            if (bws.length > 1) {
                                usingCa = true;
                            }
                        }
                    }
                    String ssStr = ss.toString();
                    if (
                        ssStr.contains("isUsingCarrierAggregation=true") ||
                        ssStr.contains("mIsUsingCarrierAggregation=true")
                    ) {
                        usingCa = true;
                    }
                    Matcher nrMatcher = Pattern.compile("nrState=([A-Z_]+)").matcher(ssStr);
                    if (nrMatcher.find()) {
                        nrState = nrMatcher.group(1);
                    }
                }
            }
        } catch (Exception ignored) {}

        ret.put("isUsingCarrierAggregation", usingCa);
        ret.put("cellBandwidthsKhz", bwArray);
        ret.put("nrState", nrState);
        ret.put("pluginVersion", "2.3");

        // Read live per-SIM SignalStrength merging callback + direct poll + reflection + toString()
        JSObject liveSigObj = readLiveSignalStrength(tm);
        ret.put("liveSignalStrength", liveSigObj);
        ret.put("rawSignalStrength", liveSigObj.optString("rawText", ""));

        // Convert real CellInfo list
        JSArray cellsArray = new JSArray();
        if (cellInfoList != null) {
            for (CellInfo ci : cellInfoList) {
                JSObject cellObj = serializeCellInfo(ci);
                if (cellObj != null) {
                    cellsArray.put(cellObj);
                }
            }
        }
        ret.put("cells", cellsArray);

        if (includeRootDumpsys) {
            String dumpsys = runSuCapture(
                "dumpsys telephony.registry | grep -E 'mPhysicalChannelConfigs|PhysicalChannelConfig|mSignalStrength' | head -n 10",
                4
            );
            ret.put("rootDumpsysCA", dumpsys);
        }

        call.resolve(ret);
    }

    private Integer pickBetterSinr(Integer current, Integer candidate) {
        if (candidate == null || !isValidSinr(candidate)) return current;
        if (current == null) return candidate;
        if (current == 0 && candidate != 0) return candidate;
        return current;
    }

    @SuppressLint("MissingPermission")
    private JSObject readLiveSignalStrength(TelephonyManager tm) {
        JSObject obj = new JSObject();
        SignalStrength polledSig = null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                polledSig = tm.getSignalStrength();
            }
        } catch (Exception ignored) {}

        SignalStrength cbSig = latestSignalStrength;
        SignalStrength[] candidates = new SignalStrength[] { cbSig, polledSig };

        Integer bestLteRsrp = null;
        Integer bestLteRsrq = null;
        Integer bestLteSinr = null;
        Integer bestLteRssi = null;
        Integer bestLteCqi = null;
        Integer bestLteTa = null;
        Integer bestNrRsrp = null;
        Integer bestNrRsrq = null;
        Integer bestNrSinr = null;
        String sinrSource = "none";
        String rawText = "";

        for (int idx = 0; idx < candidates.length; idx++) {
            SignalStrength sig = candidates[idx];
            if (sig == null) continue;
            String srcLabel = idx == 0 ? "callback" : "getSignalStrength";

            String sigStr = "";
            try {
                sigStr = sig.toString();
                if (rawText.isEmpty() && sigStr != null) {
                    rawText = sigStr.length() > 450 ? sigStr.substring(0, 450) : sigStr;
                }
            } catch (Exception ignored) {}

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    List<CellSignalStrengthLte> lteList = sig.getCellSignalStrengths(
                        CellSignalStrengthLte.class
                    );
                    if (lteList != null && !lteList.isEmpty()) {
                        CellSignalStrengthLte lte = lteList.get(0);
                        if (bestLteRsrp == null && isValidGenericInt(lte.getRsrp())) {
                            bestLteRsrp = lte.getRsrp();
                        }
                        if (bestLteRsrq == null && isValidGenericInt(lte.getRsrq())) {
                            bestLteRsrq = lte.getRsrq();
                        }
                        if (bestLteRssi == null && isValidGenericInt(lte.getRssi())) {
                            bestLteRssi = lte.getRssi();
                        }
                        if (bestLteCqi == null && isValidGenericInt(lte.getCqi())) {
                            bestLteCqi = lte.getCqi();
                        }
                        if (bestLteTa == null && isValidGenericInt(lte.getTimingAdvance())) {
                            bestLteTa = lte.getTimingAdvance();
                        }
                        int rssnr = lte.getRssnr();
                        Integer nextSinr = pickBetterSinr(bestLteSinr, rssnr);
                        if (!Objects.equals(nextSinr, bestLteSinr)) {
                            bestLteSinr = nextSinr;
                            sinrSource = srcLabel;
                        }
                    }
                } catch (Exception ignored) {}

                try {
                    List<CellSignalStrengthNr> nrList = sig.getCellSignalStrengths(
                        CellSignalStrengthNr.class
                    );
                    if (nrList != null && !nrList.isEmpty()) {
                        CellSignalStrengthNr nr = nrList.get(0);
                        int rsrp = nr.getSsRsrp();
                        if (rsrp == CellInfo.UNAVAILABLE) rsrp = nr.getCsiRsrp();
                        int rsrq = nr.getSsRsrq();
                        if (rsrq == CellInfo.UNAVAILABLE) rsrq = nr.getCsiRsrq();
                        int sinr = nr.getSsSinr();
                        if (sinr == CellInfo.UNAVAILABLE) sinr = nr.getCsiSinr();

                        if (bestNrRsrp == null && isValidGenericInt(rsrp)) bestNrRsrp = rsrp;
                        if (bestNrRsrq == null && isValidGenericInt(rsrq)) bestNrRsrq = rsrq;
                        Integer nextNrSinr = pickBetterSinr(bestNrSinr, sinr);
                        if (!Objects.equals(nextNrSinr, bestNrSinr)) {
                            bestNrSinr = nextNrSinr;
                            sinrSource = srcLabel + "-nr";
                        }
                    }
                } catch (Exception ignored) {}
            }

            // OEM Reflection fallback: SignalStrength.getLteRssnr() (works on Xiaomi/Oppo/Vivo/Samsung/MTK ROMs)
            if (bestLteSinr == null || bestLteSinr == 0) {
                try {
                    Method m = sig.getClass().getMethod("getLteRssnr");
                    Object val = m.invoke(sig);
                    if (val instanceof Integer) {
                        Integer nextSinr = pickBetterSinr(bestLteSinr, (Integer) val);
                        if (!Objects.equals(nextSinr, bestLteSinr)) {
                            bestLteSinr = nextSinr;
                            sinrSource = "reflection";
                        }
                    }
                } catch (Exception ignored) {}
            }

            // Full multi-match toString() fallback (allows spaces around '=' & checks all OEM field names)
            if (sigStr != null && !sigStr.isEmpty()) {
                if (bestLteSinr == null || bestLteSinr == 0) {
                    Integer strSinr = extractBestSinrRegex(
                        sigStr,
                        "(?:rssnr|lteRssnr|lteSnr|mRssnr|sinr|snr)\\s*[:=]\\s*(-?\\d+)"
                    );
                    Integer nextSinr = pickBetterSinr(bestLteSinr, strSinr);
                    if (!Objects.equals(nextSinr, bestLteSinr)) {
                        bestLteSinr = nextSinr;
                        sinrSource = "toString";
                    }
                }
                if (bestLteRsrp == null) {
                    Integer strRsrp = extractIntRegex(sigStr, "\\brsrp\\s*[:=]\\s*(-?\\d+)");
                    if (strRsrp != null && strRsrp >= -140 && strRsrp <= -40) {
                        bestLteRsrp = strRsrp;
                    }
                }
                if (bestLteRsrq == null) {
                    Integer strRsrq = extractIntRegex(sigStr, "\\brsrq\\s*[:=]\\s*(-?\\d+)");
                    if (strRsrq != null && strRsrq >= -34 && strRsrq <= 3) {
                        bestLteRsrq = strRsrq;
                    }
                }
                if (bestNrSinr == null || bestNrSinr == 0) {
                    Integer strNrSinr = extractBestSinrRegex(
                        sigStr,
                        "(?:ssSinr|csiSinr)\\s*[:=]\\s*(-?\\d+)"
                    );
                    Integer nextNrSinr = pickBetterSinr(bestNrSinr, strNrSinr);
                    if (!Objects.equals(nextNrSinr, bestNrSinr)) {
                        bestNrSinr = nextNrSinr;
                        sinrSource = "toString-nr";
                    }
                }
            }
        }

        obj.put("lteRsrp", bestLteRsrp != null ? bestLteRsrp : JSONObject.NULL);
        obj.put("lteRsrq", bestLteRsrq != null ? bestLteRsrq : JSONObject.NULL);
        obj.put("lteSinr", bestLteSinr != null ? bestLteSinr : JSONObject.NULL);
        obj.put("lteRssi", bestLteRssi != null ? bestLteRssi : JSONObject.NULL);
        obj.put("lteCqi", bestLteCqi != null ? bestLteCqi : JSONObject.NULL);
        obj.put("lteTa", bestLteTa != null ? bestLteTa : JSONObject.NULL);
        obj.put("nrRsrp", bestNrRsrp != null ? bestNrRsrp : JSONObject.NULL);
        obj.put("nrRsrq", bestNrRsrq != null ? bestNrRsrq : JSONObject.NULL);
        obj.put("nrSinr", bestNrSinr != null ? bestNrSinr : JSONObject.NULL);
        obj.put("sinrSource", sinrSource);
        obj.put("rawText", rawText);

        return obj;
    }

    private boolean isValidGenericInt(int value) {
        return !(
            value == Integer.MAX_VALUE ||
            value == Integer.MIN_VALUE ||
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && value == CellInfo.UNAVAILABLE)
        );
    }

    private Integer extractBestSinrRegex(String text, String pattern) {
        if (text == null) return null;
        Integer best = null;
        Matcher m = Pattern.compile(pattern, Pattern.CASE_INSENSITIVE).matcher(text);
        while (m.find()) {
            try {
                int val = Integer.parseInt(m.group(1));
                best = pickBetterSinr(best, val);
            } catch (NumberFormatException ignored) {}
        }
        return best;
    }

    private Integer extractIntRegex(String text, String pattern) {
        if (text == null) return null;
        Matcher m = Pattern.compile(pattern, Pattern.CASE_INSENSITIVE).matcher(text);
        if (m.find()) {
            try {
                return Integer.parseInt(m.group(1));
            } catch (NumberFormatException ignored) {}
        }
        return null;
    }

    private JSObject serializeCellInfo(CellInfo cellInfo) {
        JSObject obj = new JSObject();
        obj.put("registered", cellInfo.isRegistered());

        if (cellInfo instanceof CellInfoLte) {
            CellInfoLte lte = (CellInfoLte) cellInfo;
            CellIdentityLte id = lte.getCellIdentity();
            CellSignalStrengthLte ss = lte.getCellSignalStrength();

            obj.put("type", "LTE");
            Integer band = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                int[] bands = id.getBands();
                if (bands != null && bands.length > 0 && bands[0] > 0) {
                    band = bands[0];
                }
            }
            obj.put("band", band != null ? band : JSONObject.NULL);
            putValidInt(obj, "arfcn", id.getEarfcn());
            putValidInt(obj, "pci", id.getPci());
            putValidInt(obj, "ci", id.getCi());
            putValidInt(obj, "tac", id.getTac());

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                putValidInt(obj, "bandwidthKhz", id.getBandwidth());
                obj.put("mcc", id.getMccString() != null ? id.getMccString() : JSONObject.NULL);
                obj.put("mnc", id.getMncString() != null ? id.getMncString() : JSONObject.NULL);
            } else {
                obj.put("bandwidthKhz", JSONObject.NULL);
                obj.put("mcc", JSONObject.NULL);
                obj.put("mnc", JSONObject.NULL);
            }
            obj.put(
                "operatorAlpha",
                id.getOperatorAlphaLong() != null
                    ? id.getOperatorAlphaLong().toString()
                    : JSONObject.NULL
            );

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                putValidInt(obj, "rsrp", ss.getRsrp());
                putValidInt(obj, "rsrq", ss.getRsrq());
                Integer cellSinr = isValidSinr(ss.getRssnr()) ? ss.getRssnr() : null;
                if (cellSinr == null || cellSinr == 0) {
                    Integer fromStr = extractBestSinrRegex(
                        ss.toString(),
                        "(?:rssnr|sinr|snr)\\s*[:=]\\s*(-?\\d+)"
                    );
                    cellSinr = pickBetterSinr(cellSinr, fromStr);
                }
                obj.put("sinr", cellSinr != null ? cellSinr : JSONObject.NULL);
                putValidInt(obj, "cqi", ss.getCqi());
            } else {
                putValidInt(obj, "rsrp", ss.getDbm());
                obj.put("rsrq", JSONObject.NULL);
                obj.put("sinr", JSONObject.NULL);
                obj.put("cqi", JSONObject.NULL);
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                putValidInt(obj, "rssi", ss.getRssi());
            } else {
                obj.put("rssi", JSONObject.NULL);
            }
            putValidInt(obj, "timingAdvance", ss.getTimingAdvance());
            return obj;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && cellInfo instanceof CellInfoNr) {
            CellInfoNr nr = (CellInfoNr) cellInfo;
            CellIdentityNr id = (CellIdentityNr) nr.getCellIdentity();
            CellSignalStrengthNr ss = (CellSignalStrengthNr) nr.getCellSignalStrength();

            obj.put("type", "NR");
            Integer band = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                int[] bands = id.getBands();
                if (bands != null && bands.length > 0 && bands[0] > 0) {
                    band = bands[0];
                }
            }
            obj.put("band", band != null ? band : JSONObject.NULL);
            putValidInt(obj, "arfcn", id.getNrarfcn());
            putValidInt(obj, "pci", id.getPci());
            long nci = id.getNci();
            obj.put("ci", (nci != CellInfo.UNAVAILABLE_LONG && nci >= 0) ? nci : JSONObject.NULL);
            putValidInt(obj, "tac", id.getTac());
            obj.put("bandwidthKhz", JSONObject.NULL);
            obj.put("mcc", id.getMccString() != null ? id.getMccString() : JSONObject.NULL);
            obj.put("mnc", id.getMncString() != null ? id.getMncString() : JSONObject.NULL);
            obj.put(
                "operatorAlpha",
                id.getOperatorAlphaLong() != null
                    ? id.getOperatorAlphaLong().toString()
                    : JSONObject.NULL
            );

            int rsrp = ss.getSsRsrp();
            if (rsrp == CellInfo.UNAVAILABLE) rsrp = ss.getCsiRsrp();
            int rsrq = ss.getSsRsrq();
            if (rsrq == CellInfo.UNAVAILABLE) rsrq = ss.getCsiRsrq();
            int sinr = ss.getSsSinr();
            if (sinr == CellInfo.UNAVAILABLE) sinr = ss.getCsiSinr();

            putValidInt(obj, "rsrp", rsrp);
            putValidInt(obj, "rsrq", rsrq);
            putValidSinr(obj, "sinr", sinr);
            obj.put("rssi", JSONObject.NULL);
            obj.put("cqi", JSONObject.NULL);
            obj.put("timingAdvance", JSONObject.NULL);
            return obj;
        }

        if (cellInfo instanceof CellInfoWcdma) {
            CellInfoWcdma w = (CellInfoWcdma) cellInfo;
            CellIdentityWcdma id = w.getCellIdentity();
            CellSignalStrengthWcdma ss = w.getCellSignalStrength();

            obj.put("type", "WCDMA");
            obj.put("band", JSONObject.NULL);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                putValidInt(obj, "arfcn", id.getUarfcn());
            } else {
                obj.put("arfcn", JSONObject.NULL);
            }
            putValidInt(obj, "pci", id.getPsc());
            putValidInt(obj, "ci", id.getCid());
            putValidInt(obj, "tac", id.getLac());
            obj.put("bandwidthKhz", 5000);
            obj.put("mcc", JSONObject.NULL);
            obj.put("mnc", JSONObject.NULL);
            obj.put("operatorAlpha", JSONObject.NULL);
            putValidInt(obj, "rsrp", ss.getDbm());
            obj.put("rsrq", JSONObject.NULL);
            obj.put("sinr", JSONObject.NULL);
            obj.put("rssi", JSONObject.NULL);
            obj.put("cqi", JSONObject.NULL);
            obj.put("timingAdvance", JSONObject.NULL);
            return obj;
        }

        if (cellInfo instanceof CellInfoGsm) {
            CellInfoGsm g = (CellInfoGsm) cellInfo;
            CellIdentityGsm id = g.getCellIdentity();
            CellSignalStrengthGsm ss = g.getCellSignalStrength();

            obj.put("type", "GSM");
            obj.put("band", JSONObject.NULL);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                putValidInt(obj, "arfcn", id.getArfcn());
            } else {
                obj.put("arfcn", JSONObject.NULL);
            }
            obj.put("pci", JSONObject.NULL);
            putValidInt(obj, "ci", id.getCid());
            putValidInt(obj, "tac", id.getLac());
            obj.put("bandwidthKhz", 200);
            obj.put("mcc", JSONObject.NULL);
            obj.put("mnc", JSONObject.NULL);
            obj.put("operatorAlpha", JSONObject.NULL);
            putValidInt(obj, "rsrp", ss.getDbm());
            obj.put("rsrq", JSONObject.NULL);
            obj.put("sinr", JSONObject.NULL);
            obj.put("rssi", JSONObject.NULL);
            obj.put("cqi", JSONObject.NULL);
            obj.put("timingAdvance", JSONObject.NULL);
            return obj;
        }

        return null;
    }

    private boolean isValidSinr(int value) {
        if (
            value == Integer.MAX_VALUE ||
            value == Integer.MIN_VALUE ||
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && value == CellInfo.UNAVAILABLE)
        ) {
            return false;
        }
        // Valid 3GPP RSSNR / NR-SINR in 1 dB (-20..30) or 0.1 dB (-200..300) scale
        return value >= -200 && value <= 300;
    }

    private void putValidSinr(JSObject obj, String key, int value) {
        if (isValidSinr(value)) {
            obj.put(key, value);
        } else {
            obj.put(key, JSONObject.NULL);
        }
    }

    private void putValidInt(JSObject obj, String key, int value) {
        if (
            value == Integer.MAX_VALUE ||
            value == Integer.MIN_VALUE ||
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && value == CellInfo.UNAVAILABLE)
        ) {
            obj.put(key, JSONObject.NULL);
        } else {
            obj.put(key, value);
        }
    }

    private String networkTypeToString(int type) {
        switch (type) {
            case TelephonyManager.NETWORK_TYPE_NR:
                return "NR";
            case TelephonyManager.NETWORK_TYPE_LTE:
                return "LTE";
            case 19: // NETWORK_TYPE_LTE_CA (hidden/legacy constant)
                return "LTE_CA";
            case TelephonyManager.NETWORK_TYPE_HSPAP:
                return "HSPA+";
            case TelephonyManager.NETWORK_TYPE_HSPA:
            case TelephonyManager.NETWORK_TYPE_HSDPA:
            case TelephonyManager.NETWORK_TYPE_HSUPA:
                return "HSPA";
            case TelephonyManager.NETWORK_TYPE_UMTS:
                return "UMTS";
            case TelephonyManager.NETWORK_TYPE_EDGE:
                return "EDGE";
            case TelephonyManager.NETWORK_TYPE_GPRS:
                return "GPRS";
            default:
                return "UNKNOWN";
        }
    }

    @PluginMethod
    public void openHiddenMenu(PluginCall call) {
        String target = call.getString("target", "radioInfo");
        String dialFallback = "*#*#4636#*#*";
        String[][] candidates;

        if ("samsungBand".equals(target)) {
            dialFallback = "*#2263#";
            candidates = new String[][] {
                {
                    "com.samsung.android.app.telephonyui",
                    "com.samsung.android.app.telephonyui.hiddennetworksetting.MainActivity"
                }
            };
        } else if ("mtkBand".equals(target)) {
            dialFallback = "*#*#3646633#*#*";
            candidates = new String[][] {
                { "com.mediatek.engineermode", "com.mediatek.engineermode.bandselect.BandSelect" },
                { "com.mediatek.engineermode", "com.mediatek.engineermode.EngineerMode" }
            };
        } else {
            dialFallback = "*#*#4636#*#*";
            candidates = new String[][] {
                { "com.android.phone", "com.android.phone.settings.RadioInfo" },
                { "com.android.settings", "com.android.settings.RadioInfo" }
            };
        }

        for (String[] pair : candidates) {
            try {
                Intent intent = new Intent(Intent.ACTION_MAIN);
                intent.setComponent(new ComponentName(pair[0], pair[1]));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                JSObject res = new JSObject();
                res.put("opened", "activity");
                res.put("component", pair[0] + "/" + pair[1]);
                call.resolve(res);
                return;
            } catch (Exception ignored) {
                // Try next candidate or fall back to dialer
            }
        }

        try {
            Intent dialIntent = new Intent(Intent.ACTION_DIAL);
            dialIntent.setData(Uri.parse("tel:" + Uri.encode(dialFallback)));
            dialIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(dialIntent);
            JSObject res = new JSObject();
            res.put("opened", "dialer");
            res.put("code", dialFallback);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Gagal membuka menu radio: " + e.getMessage());
        }
    }

    @PluginMethod
    public void checkRootAccess(PluginCall call) {
        executor.execute(() -> {
            String out = runSuCapture("id", 5);
            boolean hasRoot = out != null && out.contains("uid=0");
            JSObject res = new JSObject();
            res.put("hasRoot", hasRoot);
            res.put("output", out != null ? out.trim() : "");
            call.resolve(res);
        });
    }

    @PluginMethod
    public void executeRootCommand(PluginCall call) {
        String command = call.getString("command", "");
        if (command == null || command.trim().isEmpty()) {
            call.reject("Perintah root tidak boleh kosong.");
            return;
        }

        executor.execute(() -> {
            Process proc = null;
            try {
                ProcessBuilder pb = new ProcessBuilder("su", "-c", command);
                pb.redirectErrorStream(true);
                proc = pb.start();
                StringBuilder output = new StringBuilder();
                try (
                    BufferedReader reader = new BufferedReader(
                        new InputStreamReader(proc.getInputStream())
                    )
                ) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        output.append(line).append("\n");
                    }
                }
                boolean finished = proc.waitFor(10, TimeUnit.SECONDS);
                int exitCode = finished ? proc.exitValue() : -1;
                if (!finished) {
                    proc.destroyForcibly();
                }

                JSObject res = new JSObject();
                res.put("success", finished && exitCode == 0);
                res.put("exitCode", exitCode);
                res.put("output", output.toString().trim());
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("success", false);
                res.put("exitCode", -1);
                res.put("output", "Gagal menjalankan su (pastikan HP sudah Root Magisk/KernelSU): " + e.getMessage());
                call.resolve(res);
            } finally {
                if (proc != null) {
                    proc.destroy();
                }
            }
        });
    }

    private String runSuCapture(String cmd, int timeoutSec) {
        Process proc = null;
        try {
            ProcessBuilder pb = new ProcessBuilder("su", "-c", cmd);
            pb.redirectErrorStream(true);
            proc = pb.start();
            StringBuilder sb = new StringBuilder();
            try (
                BufferedReader reader = new BufferedReader(
                    new InputStreamReader(proc.getInputStream())
                )
            ) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line).append("\n");
                }
            }
            proc.waitFor(timeoutSec, TimeUnit.SECONDS);
            return sb.toString();
        } catch (Exception e) {
            return null;
        } finally {
            if (proc != null) {
                proc.destroy();
            }
        }
    }

    // ==================== NATIVE WI-FI 2.4 GHz / 5 GHz SCAN & CONNECT ====================

    private boolean hasLocationPermissionForWifi() {
        Context ctx = getContext();
        return (
            ActivityCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        );
    }

    private String wifiStandardCodeToLabel(int code) {
        switch (code) {
            case 1:
                return "Wi-Fi Legacy";
            case 4:
                return "Wi-Fi 4";
            case 5:
                return "Wi-Fi 5";
            case 6:
                return "Wi-Fi 6";
            case 8:
                return "Wi-Fi 7";
            default:
                return "";
        }
    }

    private int channelWidthCodeToMHz(int code) {
        switch (code) {
            case ScanResult.CHANNEL_WIDTH_40MHZ:
                return 40;
            case ScanResult.CHANNEL_WIDTH_80MHZ:
                return 80;
            case ScanResult.CHANNEL_WIDTH_160MHZ:
            case ScanResult.CHANNEL_WIDTH_80MHZ_PLUS_MHZ:
                return 160;
            case ScanResult.CHANNEL_WIDTH_20MHZ:
            default:
                return 20;
        }
    }

    private String formatIpv4(int ipInt) {
        if (ipInt == 0) return "";
        return String.format(
            Locale.US,
            "%d.%d.%d.%d",
            ipInt & 0xff,
            (ipInt >> 8) & 0xff,
            (ipInt >> 16) & 0xff,
            (ipInt >> 24) & 0xff
        );
    }

    @SuppressLint("MissingPermission")
    @SuppressWarnings("deprecation")
    private JSObject buildWifiScanPayload(WifiManager wifiManager, boolean throttled) {
        JSObject ret = new JSObject();
        ret.put("granted", true);
        ret.put("wifiEnabled", wifiManager.isWifiEnabled());
        boolean supports5G = true;
        try {
            supports5G = wifiManager.is5GHzBandSupported();
        } catch (Exception ignored) {}
        ret.put("is5GHzSupported", supports5G);
        ret.put("throttled", throttled);
        ret.put("timestampMs", System.currentTimeMillis());

        JSObject connObj = new JSObject();
        try {
            WifiInfo info = wifiManager.getConnectionInfo();
            if (info != null && info.getNetworkId() != -1 && info.getFrequency() > 0) {
                connObj.put("connected", true);
                connObj.put("ssid", info.getSSID() != null ? info.getSSID() : "");
                connObj.put("bssid", info.getBSSID() != null ? info.getBSSID() : "");
                connObj.put("frequencyMHz", info.getFrequency());
                connObj.put("rssi", info.getRssi());
                connObj.put("linkSpeedMbps", info.getLinkSpeed());
                connObj.put("ipAddress", formatIpv4(info.getIpAddress()));
                String std = "";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    std = wifiStandardCodeToLabel(info.getWifiStandard());
                }
                connObj.put("wifiStandard", std);
                ret.put("connection", connObj);
            } else {
                ret.put("connection", JSONObject.NULL);
            }
        } catch (Exception e) {
            ret.put("connection", JSONObject.NULL);
        }

        JSArray networksArr = new JSArray();
        try {
            List<ScanResult> results = wifiManager.getScanResults();
            if (results != null) {
                for (ScanResult sr : results) {
                    JSObject ap = new JSObject();
                    ap.put("ssid", sr.SSID != null ? sr.SSID : "");
                    ap.put("bssid", sr.BSSID != null ? sr.BSSID : "");
                    ap.put("frequencyMHz", sr.frequency);
                    ap.put("rssi", sr.level);
                    ap.put("capabilities", sr.capabilities != null ? sr.capabilities : "");
                    ap.put("channelWidthMHz", channelWidthCodeToMHz(sr.channelWidth));
                    String std = "";
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        std = wifiStandardCodeToLabel(sr.getWifiStandard());
                    }
                    ap.put("wifiStandard", std);
                    networksArr.put(ap);
                }
            }
        } catch (Exception ignored) {}

        ret.put("networks", networksArr);
        return ret;
    }

    @SuppressLint("MissingPermission")
    @SuppressWarnings("deprecation")
    @PluginMethod
    public void scanWifiNetworks(PluginCall call) {
        if (!hasLocationPermissionForWifi()) {
            JSObject ret = new JSObject();
            ret.put("granted", false);
            ret.put("wifiEnabled", false);
            ret.put("is5GHzSupported", true);
            ret.put("throttled", false);
            ret.put("timestampMs", System.currentTimeMillis());
            ret.put("connection", JSONObject.NULL);
            ret.put("networks", new JSArray());
            call.resolve(ret);
            return;
        }

        Context appCtx = getContext().getApplicationContext();
        WifiManager wifiManager = (WifiManager) appCtx.getSystemService(Context.WIFI_SERVICE);
        if (wifiManager == null) {
            call.reject("WifiManager tidak tersedia pada perangkat ini.");
            return;
        }

        if (!wifiManager.isWifiEnabled()) {
            call.resolve(buildWifiScanPayload(wifiManager, false));
            return;
        }

        boolean triggerFreshScan = Boolean.TRUE.equals(call.getBoolean("activeScan", true));
        if (!triggerFreshScan) {
            call.resolve(buildWifiScanPayload(wifiManager, false));
            return;
        }

        final AtomicBoolean completed = new AtomicBoolean(false);
        final BroadcastReceiver[] receiverHolder = new BroadcastReceiver[1];

        Runnable finishScan = () -> {
            if (completed.compareAndSet(false, true)) {
                try {
                    if (receiverHolder[0] != null) {
                        appCtx.unregisterReceiver(receiverHolder[0]);
                    }
                } catch (Exception ignored) {}
                call.resolve(buildWifiScanPayload(wifiManager, false));
            }
        };

        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                boolean updated = intent.getBooleanExtra(WifiManager.EXTRA_RESULTS_UPDATED, false);
                if (completed.compareAndSet(false, true)) {
                    mainHandler.removeCallbacks(finishScan);
                    try {
                        appCtx.unregisterReceiver(this);
                    } catch (Exception ignored) {}
                    call.resolve(buildWifiScanPayload(wifiManager, !updated));
                }
            }
        };
        receiverHolder[0] = receiver;

        try {
            IntentFilter filter = new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                appCtx.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                appCtx.registerReceiver(receiver, filter);
            }
        } catch (Exception ignored) {}

        boolean started = false;
        try {
            started = wifiManager.startScan();
        } catch (Exception ignored) {}

        if (!started) {
            // Android 9+ background scan throttling: return latest fresh OS scan cache immediately
            if (completed.compareAndSet(false, true)) {
                try {
                    appCtx.unregisterReceiver(receiver);
                } catch (Exception ignored) {}
                call.resolve(buildWifiScanPayload(wifiManager, true));
            }
            return;
        }

        // Wait up to 4.5s for fresh hardware scan callback
        mainHandler.postDelayed(finishScan, 4500);
    }

    private synchronized void releaseActiveWifiBinding() {
        Context appCtx = getContext() != null ? getContext().getApplicationContext() : null;
        if (appCtx == null) return;
        ConnectivityManager cm = (ConnectivityManager) appCtx.getSystemService(
            Context.CONNECTIVITY_SERVICE
        );
        if (cm == null) return;

        if (activeWifiNetworkCallback != null) {
            try {
                cm.unregisterNetworkCallback(activeWifiNetworkCallback);
            } catch (Exception ignored) {}
            activeWifiNetworkCallback = null;
        }
        try {
            cm.bindProcessToNetwork(null);
        } catch (Exception ignored) {}
    }

    @SuppressLint("MissingPermission")
    @SuppressWarnings("deprecation")
    @PluginMethod
    public void connectWifiNetwork(PluginCall call) {
        String ssid = call.getString("ssid", "");
        String bssid = call.getString("bssid", "");
        String password = call.getString("password", "");
        String security = call.getString("security", "WPA2");
        boolean lockToBssid = Boolean.TRUE.equals(call.getBoolean("lockToBssid", true));
        String mode = call.getString("mode", "direct"); // "direct" or "suggestion"

        if (ssid == null || ssid.trim().isEmpty()) {
            call.reject("SSID Wi-Fi tidak boleh kosong.");
            return;
        }

        Context appCtx = getContext().getApplicationContext();
        WifiManager wifiManager = (WifiManager) appCtx.getSystemService(Context.WIFI_SERVICE);
        if (wifiManager == null) {
            call.reject("WifiManager tidak tersedia.");
            return;
        }
        if (!wifiManager.isWifiEnabled()) {
            JSObject res = new JSObject();
            res.put("connected", false);
            res.put("message", "Wi-Fi perangkat sedang nonaktif. Aktifkan Wi-Fi terlebih dahulu.");
            call.resolve(res);
            return;
        }

        // Android 10+ (API 29+): WifiNetworkSuggestion (persistent system) or WifiNetworkSpecifier (direct BSSID-locked in-app)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            if ("suggestion".equals(mode)) {
                try {
                    WifiNetworkSuggestion.Builder sb = new WifiNetworkSuggestion.Builder().setSsid(
                        ssid
                    );
                    if (lockToBssid && bssid != null && !bssid.trim().isEmpty()) {
                        try {
                            sb.setBssid(MacAddress.fromString(bssid.trim()));
                        } catch (Exception ignored) {}
                    }
                    if (!"OPEN".equalsIgnoreCase(security) && password != null && !password.isEmpty()) {
                        if ("WPA3".equalsIgnoreCase(security)) {
                            sb.setWpa3Passphrase(password);
                        } else {
                            sb.setWpa2Passphrase(password);
                        }
                    }
                    List<WifiNetworkSuggestion> list = new ArrayList<>();
                    list.add(sb.build());
                    int status = wifiManager.addNetworkSuggestions(list);
                    JSObject res = new JSObject();
                    boolean ok =
                        status == WifiManager.STATUS_NETWORK_SUGGESTIONS_SUCCESS ||
                        status == WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_ADD_DUPLICATE;
                    res.put("connected", ok);
                    res.put("method", "suggestion");
                    res.put("statusCode", status);
                    res.put(
                        "message",
                        ok
                            ? "Profil Wi-Fi " + ssid + " berhasil disimpan ke sistem Android (prioritas " + (lockToBssid ? "BSSID terkunci" : "otomatis") + ")."
                            : "Gagal menambahkan saran Wi-Fi sistem (kode " + status + ")."
                    );
                    call.resolve(res);
                    return;
                } catch (Exception e) {
                    call.reject("Gagal menyimpan profil Wi-Fi: " + e.getMessage());
                    return;
                }
            }

            ConnectivityManager cm = (ConnectivityManager) appCtx.getSystemService(
                Context.CONNECTIVITY_SERVICE
            );
            if (cm == null) {
                call.reject("ConnectivityManager tidak tersedia.");
                return;
            }

            try {
                WifiNetworkSpecifier.Builder specBuilder = new WifiNetworkSpecifier.Builder().setSsid(
                    ssid
                );
                if (lockToBssid && bssid != null && !bssid.trim().isEmpty()) {
                    try {
                        specBuilder.setBssid(MacAddress.fromString(bssid.trim()));
                    } catch (Exception ignored) {}
                }
                if (!"OPEN".equalsIgnoreCase(security) && password != null && !password.isEmpty()) {
                    if ("WPA3".equalsIgnoreCase(security)) {
                        specBuilder.setWpa3Passphrase(password);
                    } else {
                        specBuilder.setWpa2Passphrase(password);
                    }
                }

                NetworkRequest request = new NetworkRequest.Builder()
                    .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                    .setNetworkSpecifier(specBuilder.build())
                    .build();

                releaseActiveWifiBinding();

                final AtomicBoolean done = new AtomicBoolean(false);
                ConnectivityManager.NetworkCallback cb = new ConnectivityManager.NetworkCallback() {
                    @Override
                    public void onAvailable(@NonNull Network network) {
                        try {
                            cm.bindProcessToNetwork(network);
                        } catch (Exception ignored) {}
                        if (done.compareAndSet(false, true)) {
                            JSObject res = new JSObject();
                            res.put("connected", true);
                            res.put("method", "specifier");
                            res.put("ssid", ssid);
                            res.put("bssid", bssid);
                            res.put(
                                "message",
                                "Terhubung langsung ke " + ssid + (lockToBssid ? " (terkunci ke pita BSSID ini)" : "") + "."
                            );
                            call.resolve(res);
                        }
                    }

                    @Override
                    public void onUnavailable() {
                        if (done.compareAndSet(false, true)) {
                            releaseActiveWifiBinding();
                            JSObject res = new JSObject();
                            res.put("connected", false);
                            res.put("method", "specifier");
                            res.put(
                                "message",
                                "Koneksi dibatalkan atau gagal autentikasi ke " + ssid + ". Periksa kata sandi atau konfirmasi dialog Android."
                            );
                            call.resolve(res);
                        }
                    }

                    @Override
                    public void onLost(@NonNull Network network) {
                        try {
                            cm.bindProcessToNetwork(null);
                        } catch (Exception ignored) {}
                    }
                };

                synchronized (this) {
                    activeWifiNetworkCallback = cb;
                }
                cm.requestNetwork(request, cb, 25000);
                return;
            } catch (Exception e) {
                call.reject("Gagal meminta koneksi Wi-Fi Android: " + e.getMessage());
                return;
            }
        }

        // Android 8 - 9 (API 26-28): Legacy WifiConfiguration connect
        try {
            WifiConfiguration conf = new WifiConfiguration();
            conf.SSID = "\"" + ssid.replace("\"", "\\\"") + "\"";
            if (lockToBssid && bssid != null && !bssid.trim().isEmpty()) {
                conf.BSSID = bssid.trim();
            }
            if ("OPEN".equalsIgnoreCase(security)) {
                conf.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.NONE);
            } else {
                conf.preSharedKey = "\"" + (password != null ? password : "") + "\"";
            }

            int netId = wifiManager.addNetwork(conf);
            if (netId == -1) {
                JSObject res = new JSObject();
                res.put("connected", false);
                res.put("method", "legacy");
                res.put("message", "Sistem Android menolak penambahan konfigurasi Wi-Fi " + ssid + ".");
                call.resolve(res);
                return;
            }
            wifiManager.disconnect();
            boolean enabled = wifiManager.enableNetwork(netId, true);
            wifiManager.reconnect();

            JSObject res = new JSObject();
            res.put("connected", enabled);
            res.put("method", "legacy");
            res.put("ssid", ssid);
            res.put("bssid", bssid);
            res.put(
                "message",
                enabled
                    ? "Menghubungkan ke " + ssid + " melalui konfigurasi Wi-Fi perangkat..."
                    : "Gagal mengaktifkan jaringan " + ssid + "."
            );
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Gagal menghubungkan Wi-Fi: " + e.getMessage());
        }
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void disconnectWifiNetwork(PluginCall call) {
        releaseActiveWifiBinding();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            try {
                Context appCtx = getContext().getApplicationContext();
                WifiManager wifiManager = (WifiManager) appCtx.getSystemService(
                    Context.WIFI_SERVICE
                );
                if (wifiManager != null) {
                    wifiManager.disconnect();
                }
            } catch (Exception ignored) {}
        }
        JSObject res = new JSObject();
        res.put("disconnected", true);
        call.resolve(res);
    }

    @PluginMethod
    public void openWifiSettings(PluginCall call) {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                intent = new Intent(Settings.Panel.ACTION_WIFI);
            } else {
                intent = new Intent(Settings.ACTION_WIFI_SETTINGS);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject res = new JSObject();
            res.put("opened", true);
            call.resolve(res);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_WIFI_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                JSObject res = new JSObject();
                res.put("opened", true);
                call.resolve(res);
            } catch (Exception ex) {
                call.reject("Gagal membuka panel Wi-Fi Android: " + ex.getMessage());
            }
        }
    }
}
