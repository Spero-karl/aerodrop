package com.aerodrop.android.network

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.net.ServerSocket
import java.net.Socket

/**
 * Serveur HTTP local embarqué sur le téléphone Android (port 8080).
 * Permet la "Connexion PC" façon Xender : le PC ouvre l'adresse Wi-Fi / Hotspot
 * dans son navigateur sans aucun logiciel ni câble USB.
 */
class PcConnectServer(
    private val port: Int = 8080,
    private val sharedFolderProvider: () -> List<File>
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var serverSocket: ServerSocket? = null
    private var acceptJob: Job? = null

    fun start() {
        if (acceptJob?.isActive == true) return
        acceptJob = scope.launch {
            serverSocket = ServerSocket(port)
            while (isActive) {
                val client = serverSocket?.accept() ?: break
                launch { handleClient(client) }
            }
        }
    }

    fun stop() {
        acceptJob?.cancel()
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
    }

    private fun handleClient(socket: Socket) {
        socket.use { s ->
            s.tcpNoDelay = true
            s.sendBufferSize = 1024 * 1024
            val reader = BufferedInputStream(s.getInputStream()).bufferedReader()
            val requestLine = reader.readLine() ?: return
            val path = requestLine.split(" ").getOrNull(1) ?: "/"
            val out = BufferedOutputStream(s.getOutputStream(), 1024 * 1024)

            if (path.startsWith("/download/")) {
                val targetName = path.removePrefix("/download/")
                val file = sharedFolderProvider().firstOrNull { it.name == targetName }
                if (file != null && file.exists()) {
                    val header = buildString {
                        append("HTTP/1.1 200 OK\r\n")
                        append("Content-Type: application/octet-stream\r\n")
                        append("Content-Disposition: attachment; filename=\"${file.name}\"\r\n")
                        append("Content-Length: ${file.length()}\r\n")
                        append("Connection: close\r\n\r\n")
                    }
                    out.write(header.toByteArray())
                    FileInputStream(file).use { fis ->
                        val buf = ByteArray(512 * 1024)
                        while (true) {
                            val n = fis.read(buf)
                            if (n <= 0) break
                            out.write(buf, 0, n)
                        }
                    }
                    out.flush()
                    return
                }
            }

            val itemsHtml = sharedFolderProvider().joinToString("") { f ->
                "<li><a href=\"/download/${f.name}\">${f.name}</a> (${f.length() / (1024 * 1024)} Mo)</li>"
            }
            val html = """
                <!doctype html><html lang="fr"><head><meta charset="utf-8"><title>AeroDrop PC</title></head>
                <body style="font-family:sans-serif;max-width:720px;margin:40px auto;padding:16px">
                <h1>AeroDrop — Connexion PC</h1>
                <p>Téléchargez vos fichiers directement depuis votre téléphone Android via Wi-Fi.</p>
                <ul>$itemsHtml</ul>
                </body></html>
            """.trimIndent().toByteArray()

            val header = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${html.size}\r\nConnection: close\r\n\r\n"
            out.write(header.toByteArray())
            out.write(html)
            out.flush()
        }
    }
}
