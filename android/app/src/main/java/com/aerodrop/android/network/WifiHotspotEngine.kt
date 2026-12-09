package com.aerodrop.android.network

import android.annotation.SuppressLint
import android.content.Context
import android.net.wifi.WifiManager
import android.net.wifi.p2p.WifiP2pConfig
import android.net.wifi.p2p.WifiP2pDevice
import android.net.wifi.p2p.WifiP2pManager
import android.os.Build
import android.os.Looper
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.net.Inet4Address
import java.net.NetworkInterface

data class HotspotInfo(
    val active: Boolean = false,
    val ssid: String = "",
    val passphrase: String = "",
    val localIp: String = "192.168.43.1",
    val error: String? = null
)

/**
 * Gère la création du Point d'accès local sans données mobiles (LocalOnlyHotspot)
 * et le jumelage Wi-Fi Direct P2P (WifiP2pManager) entre deux appareils Android.
 */
class WifiHotspotEngine(private val context: Context) {

    private val wifiManager =
        context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private val p2pManager =
        context.getSystemService(Context.WIFI_P2P_SERVICE) as? WifiP2pManager
    private val p2pChannel: WifiP2pManager.Channel? =
        p2pManager?.initialize(context, Looper.getMainLooper(), null)

    private var hotspotReservation: WifiManager.LocalOnlyHotspotReservation? = null

    private val _hotspotState = MutableStateFlow(HotspotInfo())
    val hotspotState: StateFlow<HotspotInfo> = _hotspotState

    private val _discoveredPeers = MutableStateFlow<List<WifiP2pDevice>>(emptyList())
    val discoveredPeers: StateFlow<List<WifiP2pDevice>> = _discoveredPeers

    @SuppressLint("MissingPermission")
    fun startLocalHotspotZeroData() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            _hotspotState.value = HotspotInfo(
                active = false,
                error = "Utilisez le Point d'accès Wi-Fi système sur Android < 8.0"
            )
            return
        }
        hotspotReservation?.close()
        wifiManager.startLocalOnlyHotspot(
            object : WifiManager.LocalOnlyHotspotCallback() {
                override fun onStarted(reservation: WifiManager.LocalOnlyHotspotReservation) {
                    hotspotReservation = reservation
                    val ssid = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        reservation.softApConfiguration.ssid ?: "AeroDrop_Direct"
                    } else {
                        @Suppress("DEPRECATION")
                        reservation.wifiConfiguration?.SSID ?: "AeroDrop_Direct"
                    }
                    val password = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        reservation.softApConfiguration.passphrase ?: ""
                    } else {
                        @Suppress("DEPRECATION")
                        reservation.wifiConfiguration?.preSharedKey ?: ""
                    }
                    _hotspotState.value = HotspotInfo(
                        active = true,
                        ssid = ssid,
                        passphrase = password,
                        localIp = resolveHotspotIp()
                    )
                }

                override fun onStopped() {
                    _hotspotState.value = HotspotInfo(active = false)
                }

                override fun onFailed(reason: Int) {
                    _hotspotState.value = HotspotInfo(
                        active = false,
                        error = "Impossible d'activer le point d'accès local (code $reason)"
                    )
                }
            },
            null
        )
    }

    fun stopLocalHotspot() {
        hotspotReservation?.close()
        hotspotReservation = null
        _hotspotState.value = HotspotInfo(active = false)
    }

    @SuppressLint("MissingPermission")
    fun discoverWifiDirectPeers() {
        val manager = p2pManager ?: return
        val channel = p2pChannel ?: return
        manager.discoverPeers(channel, object : WifiP2pManager.ActionListener {
            override fun onSuccess() {
                manager.requestPeers(channel) { list ->
                    _discoveredPeers.value = list.deviceList.toList()
                }
            }

            override fun onFailure(reason: Int) = Unit
        })
    }

    @SuppressLint("MissingPermission")
    fun connectWifiDirectPeer(deviceAddress: String) {
        val manager = p2pManager ?: return
        val channel = p2pChannel ?: return
        val config = WifiP2pConfig().apply {
            this.deviceAddress = deviceAddress
        }
        manager.connect(channel, config, object : WifiP2pManager.ActionListener {
            override fun onSuccess() = Unit
            override fun onFailure(reason: Int) = Unit
        })
    }

    fun resolveHotspotIp(): String {
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return "192.168.43.1"
        for (intf in interfaces) {
            val addrs = intf.inetAddresses
            while (addrs.hasMoreElements()) {
                val addr = addrs.nextElement()
                if (!addr.isLoopbackAddress && addr is Inet4Address) {
                    val host = addr.hostAddress ?: continue
                    if (host.startsWith("192.168.") || host.startsWith("10.") || host.startsWith("172.")) {
                        return host
                    }
                }
            }
        }
        return "192.168.43.1"
    }
}
