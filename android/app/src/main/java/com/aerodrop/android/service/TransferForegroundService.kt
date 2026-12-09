package com.aerodrop.android.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.aerodrop.android.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.RandomAccessFile
import java.net.InetSocketAddress
import java.net.Socket

data class TransferSessionState(
    val isRunning: Boolean = false,
    val isPaused: Boolean = false,
    val isStoppedByUser: Boolean = false,
    val currentFileName: String = "",
    val transferredBytes: Long = 0L,
    val totalBytes: Long = 0L,
    val speedMbps: Double = 0.0,
    val elapsedSeconds: Long = 0L,
    val wakeLockHeld: Boolean = false,
    val wifiLockHeld: Boolean = false,
    val completedFilesCount: Int = 0,
    val totalFilesCount: Int = 0,
    val errorMessage: String? = null
)

/**
 * Service Android de premier plan (START_STICKY) conçu pour les sessions de copie
 * très longues (jusqu'à 5h+) à haute vitesse (>20-300+ Mbps) même écran éteint
 * ou lorsque l'application est en arrière-plan.
 */
class TransferForegroundService : Service() {

    companion object {
        const val CHANNEL_ID = "aerodrop_highspeed_transfer"
        const val NOTIFICATION_ID = 4042
        const val ACTION_START_SESSION = "com.aerodrop.android.ACTION_START_SESSION"
        const val ACTION_PAUSE_SESSION = "com.aerodrop.android.ACTION_PAUSE_SESSION"
        const val ACTION_RESUME_SESSION = "com.aerodrop.android.ACTION_RESUME_SESSION"
        const val ACTION_STOP_SESSION = "com.aerodrop.android.ACTION_STOP_SESSION"

        private const val WAKE_LOCK_TAG = "AeroDrop::LongTransferWakeLock"
        private const val WIFI_LOCK_TAG = "AeroDrop::HighPerfWifiLock"
        // Durée de sécurité 6h (supérieure aux sessions de 5h) renouvelée tant que le transfert est actif
        private const val MAX_WAKELOCK_TIMEOUT_MS = 6L * 60L * 60L * 1000L
        // Tampon de 1 Mo pour saturer le lien Wi-Fi Direct / Hotspot 5 GHz
        private const val CHUNK_SIZE_BYTES = 1024 * 1024
        private const val SOCKET_BUFFER_BYTES = 2 * 1024 * 1024
    }

    inner class LocalBinder : Binder() {
        fun getService(): TransferForegroundService = this@TransferForegroundService
    }

    private val binder = LocalBinder()
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var activeJob: Job? = null
    private var timerJob: Job? = null

    private val _state = MutableStateFlow(TransferSessionState())
    val state: StateFlow<TransferSessionState> = _state

    @Volatile
    private var pausedFlag = false

    @Volatile
    private var stoppedFlag = false

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_PAUSE_SESSION -> pauseTransfer()
            ACTION_RESUME_SESSION -> resumeTransfer()
            ACTION_STOP_SESSION -> stopTransferByUser()
            ACTION_START_SESSION -> promoteToForeground()
        }
        return START_STICKY
    }

    private fun promoteToForeground() {
        val notification = buildNotification(_state.value)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC or
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
            } else {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            }
            startForeground(NOTIFICATION_ID, notification, type)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun acquireHardwareLocks() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (wakeLock == null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, WAKE_LOCK_TAG).apply {
                setReferenceCounted(false)
            }
        }
        if (wakeLock?.isHeld == false) {
            wakeLock?.acquire(MAX_WAKELOCK_TIMEOUT_MS)
        }

        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        if (wifiLock == null) {
            val wifiMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            } else {
                @Suppress("DEPRECATION")
                WifiManager.WIFI_MODE_FULL_HIGH_PERF
            }
            wifiLock = wm.createWifiLock(wifiMode, WIFI_LOCK_TAG).apply {
                setReferenceCounted(false)
            }
        }
        if (wifiLock?.isHeld == false) {
            wifiLock?.acquire()
        }

        _state.value = _state.value.copy(
            wakeLockHeld = wakeLock?.isHeld == true,
            wifiLockHeld = wifiLock?.isHeld == true
        )
    }

    private fun releaseHardwareLocks() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {
        }
        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Exception) {
        }
        _state.value = _state.value.copy(wakeLockHeld = false, wifiLockHeld = false)
    }

    /**
     * Démarre une session continue de copie de fichiers (jusqu'à 5h+) vers un pair TCP Wi-Fi Direct/Hotspot.
     * La boucle utilise RandomAccessFile + reprise sur offset afin de tolérer la pause ou l'écran éteint.
     */
    fun startBatchSend(targetHost: String, targetPort: Int, files: List<File>) {
        if (files.isEmpty()) return
        promoteToForeground()
        acquireHardwareLocks()

        pausedFlag = false
        stoppedFlag = false
        activeJob?.cancel()
        timerJob?.cancel()

        val grandTotalBytes = files.sumOf { it.length() }
        val startMs = System.currentTimeMillis()

        _state.value = TransferSessionState(
            isRunning = true,
            isPaused = false,
            isStoppedByUser = false,
            currentFileName = files.first().name,
            transferredBytes = 0L,
            totalBytes = grandTotalBytes,
            speedMbps = 0.0,
            elapsedSeconds = 0L,
            wakeLockHeld = wakeLock?.isHeld == true,
            wifiLockHeld = wifiLock?.isHeld == true,
            completedFilesCount = 0,
            totalFilesCount = files.size
        )

        timerJob = serviceScope.launch {
            while (isActive && _state.value.isRunning) {
                val elapsed = (System.currentTimeMillis() - startMs) / 1000L
                _state.value = _state.value.copy(elapsedSeconds = elapsed)
                updateNotification(_state.value)
                // Renouvelle le WakeLock toutes les 30 minutes pour les copies jusqu'à 5h+
                if (elapsed > 0 && elapsed % 1800L == 0L && wakeLock?.isHeld == true) {
                    wakeLock?.acquire(MAX_WAKELOCK_TIMEOUT_MS)
                }
                delay(1000L)
            }
        }

        activeJob = serviceScope.launch {
            var globalSent = 0L
            var completedCount = 0
            val buffer = ByteArray(CHUNK_SIZE_BYTES)

            try {
                Socket().use { socket ->
                    socket.tcpNoDelay = true
                    socket.sendBufferSize = SOCKET_BUFFER_BYTES
                    socket.soTimeout = 30_000
                    socket.connect(InetSocketAddress(targetHost, targetPort), 10_000)

                    val out = DataOutputStream(BufferedOutputStream(socket.getOutputStream(), SOCKET_BUFFER_BYTES))
                    val inputAck = DataInputStream(BufferedInputStream(socket.getInputStream()))

                    out.writeInt(files.size)

                    for (file in files) {
                        if (stoppedFlag) break
                        val fileLength = file.length()
                        out.writeUTF(file.name)
                        out.writeLong(fileLength)
                        out.flush()

                        // Le récepteur renvoie l'offset déjà reçu (reprise exacte si interruption)
                        val resumeOffset = inputAck.readLong().coerceIn(0L, fileLength)
                        globalSent += resumeOffset
                        var fileSent = resumeOffset

                        RandomAccessFile(file, "r").use { raf ->
                            raf.seek(resumeOffset)
                            var windowBytes = 0L
                            var windowStartMs = System.currentTimeMillis()

                            while (fileSent < fileLength && !stoppedFlag) {
                                while (pausedFlag && !stoppedFlag) {
                                    _state.value = _state.value.copy(isPaused = true, speedMbps = 0.0)
                                    updateNotification(_state.value)
                                    delay(200L)
                                }
                                if (stoppedFlag) break

                                val toRead = minOf(buffer.size.toLong(), fileLength - fileSent).toInt()
                                val read = raf.read(buffer, 0, toRead)
                                if (read <= 0) break

                                out.write(buffer, 0, read)
                                fileSent += read
                                globalSent += read
                                windowBytes += read

                                val now = System.currentTimeMillis()
                                val deltaMs = now - windowStartMs
                                if (deltaMs >= 400L || fileSent >= fileLength) {
                                    val mbps = if (deltaMs > 0) {
                                        (windowBytes * 8.0) / (deltaMs * 1000.0)
                                    } else {
                                        0.0
                                    }
                                    _state.value = _state.value.copy(
                                        isPaused = false,
                                        currentFileName = file.name,
                                        transferredBytes = globalSent,
                                        speedMbps = mbps,
                                        completedFilesCount = completedCount
                                    )
                                    windowBytes = 0L
                                    windowStartMs = now
                                }
                            }
                        }
                        out.flush()
                        if (!stoppedFlag) {
                            completedCount += 1
                        }
                    }
                }

                _state.value = _state.value.copy(
                    isRunning = false,
                    isPaused = false,
                    isStoppedByUser = stoppedFlag,
                    transferredBytes = globalSent,
                    completedFilesCount = completedCount
                )
            } catch (e: Exception) {
                _state.value = _state.value.copy(
                    isRunning = false,
                    errorMessage = e.localizedMessage ?: "Erreur réseau lors du transfert"
                )
            } finally {
                timerJob?.cancel()
                updateNotification(_state.value)
                releaseHardwareLocks()
                if (!stoppedFlag) {
                    delay(2000L)
                }
                stopForeground(STOP_FOREGROUND_DETACH)
            }
        }
    }

    fun pauseTransfer() {
        pausedFlag = true
        _state.value = _state.value.copy(isPaused = true, speedMbps = 0.0)
        updateNotification(_state.value)
    }

    fun resumeTransfer() {
        pausedFlag = false
        _state.value = _state.value.copy(isPaused = false)
        updateNotification(_state.value)
    }

    fun stopTransferByUser() {
        stoppedFlag = true
        pausedFlag = false
        activeJob?.cancel()
        timerJob?.cancel()
        releaseHardwareLocks()
        _state.value = _state.value.copy(
            isRunning = false,
            isPaused = false,
            isStoppedByUser = true,
            speedMbps = 0.0
        )
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        releaseHardwareLocks()
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Transferts Wi-Fi AeroDrop",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Maintient les transferts rapides actifs écran éteint et en arrière-plan"
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(channel)
        }
    }

    private fun updateNotification(st: TransferSessionState) {
        val nm = getSystemService(NotificationManager::class.java)
        nm.notify(NOTIFICATION_ID, buildNotification(st))
    }

    private fun buildNotification(st: TransferSessionState): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val pauseOrResumeIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, TransferForegroundService::class.java).apply {
                action = if (st.isPaused) ACTION_RESUME_SESSION else ACTION_PAUSE_SESSION
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val stopIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, TransferForegroundService::class.java).apply {
                action = ACTION_STOP_SESSION
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val percent = if (st.totalBytes > 0L) {
            ((st.transferredBytes * 100L) / st.totalBytes).toInt().coerceIn(0, 100)
        } else {
            0
        }

        val statusTitle = when {
            !st.isRunning && st.completedFilesCount == st.totalFilesCount && st.totalFilesCount > 0 ->
                "Copie terminée (${st.completedFilesCount} fichiers)"
            st.isPaused -> "Transfert en pause · ${st.currentFileName}"
            st.isRunning -> String.format(
                "Transfert %.1f Mbps · %s",
                st.speedMbps,
                st.currentFileName
            )
            else -> "AeroDrop prêt en arrière-plan"
        }

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle(statusTitle)
            .setContentText("$percent% · Session active écran éteint")
            .setContentIntent(openIntent)
            .setOngoing(st.isRunning)
            .setOnlyAlertOnce(true)
            .setProgress(100, percent, st.totalBytes == 0L && st.isRunning)

        if (st.isRunning) {
            builder.addAction(
                0,
                if (st.isPaused) "Reprendre" else "Pause",
                pauseOrResumeIntent
            )
            builder.addAction(0, "Arrêter", stopIntent)
        }
        return builder.build()
    }
}
