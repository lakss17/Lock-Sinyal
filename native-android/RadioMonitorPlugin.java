package id.sinyallock.rfmanager;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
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
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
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
        ret.put("pluginVersion", "2.2");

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
}
