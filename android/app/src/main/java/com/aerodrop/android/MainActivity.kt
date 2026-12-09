package com.aerodrop.android

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.aerodrop.android.network.PcConnectServer
import com.aerodrop.android.network.WifiHotspotEngine
import com.aerodrop.android.service.TransferForegroundService
import com.aerodrop.android.service.TransferSessionState

class MainActivity : ComponentActivity() {

    private var transferService: TransferForegroundService? = null
    private lateinit var hotspotEngine: WifiHotspotEngine
    private lateinit var pcServer: PcConnectServer

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val binder = service as? TransferForegroundService.LocalBinder
            transferService = binder?.getService()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            transferService = null
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        hotspotEngine = WifiHotspotEngine(this)
        pcServer = PcConnectServer(port = 8080) { emptyList() }.apply { start() }

        val serviceIntent = Intent(this, TransferForegroundService::class.java)
        bindService(serviceIntent, connection, Context.BIND_AUTO_CREATE)

        setContent {
            MaterialTheme {
                val hotspotState by hotspotEngine.hotspotState.collectAsState()
                val sessionState = transferService?.state?.collectAsState()?.value
                    ?: TransferSessionState()

                AeroDropApp(
                    session = sessionState,
                    hotspotSsid = hotspotState.ssid,
                    hotspotPass = hotspotState.passphrase,
                    hotspotActive = hotspotState.active,
                    localIp = hotspotState.localIp,
                    onStartHotspot = { hotspotEngine.startLocalHotspotZeroData() },
                    onStopHotspot = { hotspotEngine.stopLocalHotspot() },
                    onPause = { transferService?.pauseTransfer() },
                    onResume = { transferService?.resumeTransfer() },
                    onStop = { transferService?.stopTransferByUser() },
                    onRequestBatteryExemption = { requestBatteryOptimizationExemption() }
                )
            }
        }
    }

    private fun requestBatteryOptimizationExemption() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val pm = getSystemService(PowerManager::class.java)
            if (!pm.isIgnoringBatteryOptimizations(packageName)) {
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(intent)
            }
        }
    }

    override fun onDestroy() {
        pcServer.stop()
        hotspotEngine.stopLocalHotspot()
        unbindService(connection)
        super.onDestroy()
    }
}

@Composable
fun AeroDropApp(
    session: TransferSessionState,
    hotspotSsid: String,
    hotspotPass: String,
    hotspotActive: Boolean,
    localIp: String,
    onStartHotspot: () -> Unit,
    onStopHotspot: () -> Unit,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onStop: () -> Unit,
    onRequestBatteryExemption: () -> Unit
) {
    var selectedTab by remember { mutableIntStateOf(0) }

    Scaffold(
        bottomBar = {
            NavigationBar {
                NavigationBarItem(selected = selectedTab == 0, onClick = { selectedTab = 0 }, icon = {}, label = { Text("Partager") })
                NavigationBarItem(selected = selectedTab == 1, onClick = { selectedTab = 1 }, icon = {}, label = { Text("PC") })
                NavigationBarItem(selected = selectedTab == 2, onClick = { selectedTab = 2 }, icon = {}, label = { Text("Wi-Fi") })
                NavigationBarItem(selected = selectedTab == 3, onClick = { selectedTab = 3 }, icon = {}, label = { Text("Session 5h") })
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = "AeroDrop Android",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold
            )

            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = if (session.isRunning) {
                            String.format("Transfert actif · %.1f Mbps", session.speedMbps)
                        } else {
                            "Prêt pour transferts longue durée (jusqu'à 5h écran éteint)"
                        },
                        fontWeight = FontWeight.SemiBold
                    )
                    val progress = if (session.totalBytes > 0L) {
                        session.transferredBytes.toFloat() / session.totalBytes.toFloat()
                    } else 0f
                    LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth())
                    Text(
                        text = "WakeLock: ${if (session.wakeLockHeld) "Actif" else "Veille"} · WiFiLock: ${if (session.wifiLockHeld) "Haute perf" else "Veille"}",
                        style = MaterialTheme.typography.bodySmall
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (session.isRunning) {
                            OutlinedButton(onClick = if (session.isPaused) onResume else onPause) {
                                Text(if (session.isPaused) "Reprendre" else "Pause")
                            }
                            Button(onClick = onStop) {
                                Text("Arrêter")
                            }
                        } else {
                            OutlinedButton(onClick = onRequestBatteryExemption) {
                                Text("Autoriser 5h en arrière-plan")
                            }
                        }
                    }
                }
            }

            if (selectedTab == 1) {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Connexion PC sans câble", fontWeight = FontWeight.SemiBold)
                        Text("Ouvrez http://$localIp:8080 sur le navigateur du PC.")
                    }
                }
            } else if (selectedTab == 2) {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Point d'accès local (0 data mobile)", fontWeight = FontWeight.SemiBold)
                        if (hotspotActive) {
                            Text("SSID: $hotspotSsid · Mot de passe: $hotspotPass")
                            OutlinedButton(onClick = onStopHotspot) { Text("Couper le point d'accès") }
                        } else {
                            Button(onClick = onStartHotspot) { Text("Créer un point d'accès Wi-Fi") }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))
        }
    }
}
