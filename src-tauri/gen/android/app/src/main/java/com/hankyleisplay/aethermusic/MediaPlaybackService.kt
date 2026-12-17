package com.hankyleisplay.aethermusic

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.media.app.NotificationCompat.MediaStyle
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class MediaPlaybackService : Service() {

    companion object {
        private const val CHANNEL_ID = "aethermusic_playback"
        private const val NOTIFICATION_ID = 26110

        private const val ACTION_UPDATE = "com.hankyleisplay.aethermusic.action.UPDATE"
        private const val ACTION_STOP = "com.hankyleisplay.aethermusic.action.STOP"
        private const val ACTION_CMD_PLAY_PAUSE = "com.hankyleisplay.aethermusic.cmd.PLAY_PAUSE"
        private const val ACTION_CMD_PREV = "com.hankyleisplay.aethermusic.cmd.PREV"
        private const val ACTION_CMD_NEXT = "com.hankyleisplay.aethermusic.cmd.NEXT"
        private const val ACTION_CMD_CLOSE = "com.hankyleisplay.aethermusic.cmd.CLOSE"

        private const val EXTRA_TITLE = "title"
        private const val EXTRA_ARTIST = "artist"
        private const val EXTRA_ALBUM = "album"
        private const val EXTRA_COVER_URL = "cover_url"
        private const val EXTRA_DURATION_MS = "duration_ms"
        private const val EXTRA_POSITION_MS = "position_ms"
        private const val EXTRA_IS_PLAYING = "is_playing"

        @Volatile
        var actionDispatcher: ((String, Double?) -> Unit)? = null

        @Volatile
        var isCurrentlyPlaying: Boolean = false
            private set

        @Volatile
        private var serviceActive: Boolean = false

        fun updatePlayback(
            context: Context,
            title: String,
            artist: String,
            album: String,
            coverUrl: String,
            durationMs: Long,
            positionMs: Long,
            isPlaying: Boolean
        ) {
            isCurrentlyPlaying = isPlaying
            val intent = Intent(context, MediaPlaybackService::class.java).apply {
                action = ACTION_UPDATE
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_ARTIST, artist)
                putExtra(EXTRA_ALBUM, album)
                putExtra(EXTRA_COVER_URL, coverUrl)
                putExtra(EXTRA_DURATION_MS, durationMs)
                putExtra(EXTRA_POSITION_MS, positionMs)
                putExtra(EXTRA_IS_PLAYING, isPlaying)
            }
            try {
                if (isPlaying && !serviceActive) {
                    ContextCompat.startForegroundService(context, intent)
                } else {
                    context.startService(intent)
                }
            } catch (_: Throwable) {
                // Avoid crashes when Android restricts background service start
            }
        }

        fun stopPlayback(context: Context) {
            isCurrentlyPlaying = false
            if (!serviceActive) return
            try {
                val intent = Intent(context, MediaPlaybackService::class.java).apply {
                    action = ACTION_STOP
                }
                context.startService(intent)
            } catch (_: Throwable) {
                try {
                    context.stopService(Intent(context, MediaPlaybackService::class.java))
                } catch (_: Throwable) {
                }
            }
        }
    }

    private lateinit var mediaSession: MediaSessionCompat
    private lateinit var notificationManager: NotificationManager
    private lateinit var audioManager: AudioManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private val artworkExecutor = Executors.newSingleThreadExecutor()

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var audioFocusRequest: AudioFocusRequest? = null
    private var hasAudioFocus = false
    private var resumeOnFocusGain = false
    private var noisyReceiverRegistered = false
    private var isForegroundStarted = false

    private var currentTitle: String = "AetherMusic"
    private var currentArtist: String = ""
    private var currentAlbum: String = "AetherMusic"
    private var currentCoverUrl: String = ""
    private var currentDurationMs: Long = 0L
    private var currentPositionMs: Long = 0L
    private var currentPlaying: Boolean = false
    private var currentArtwork: Bitmap? = null
    private var lastLoadedArtworkUrl: String = ""

    private val becomingNoisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY && currentPlaying) {
                dispatchToWebView("pause", null)
            }
        }
    }

    private val audioFocusChangeListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        when (focusChange) {
            AudioManager.AUDIOFOCUS_LOSS -> {
                hasAudioFocus = false
                resumeOnFocusGain = false
                dispatchToWebView("pause", null)
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                hasAudioFocus = false
                if (currentPlaying) {
                    resumeOnFocusGain = true
                    dispatchToWebView("pause", null)
                }
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                if (currentPlaying) {
                    dispatchToWebView("duck", null)
                }
            }
            AudioManager.AUDIOFOCUS_GAIN -> {
                hasAudioFocus = true
                dispatchToWebView("unduck", null)
                if (resumeOnFocusGain) {
                    resumeOnFocusGain = false
                    dispatchToWebView("play", null)
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        serviceActive = true
        notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        createNotificationChannel()

        mediaSession = MediaSessionCompat(this, "AetherMusicSession").apply {
            setCallback(object : MediaSessionCompat.Callback() {
                override fun onPlay() {
                    dispatchToWebView("play", null)
                }

                override fun onPause() {
                    dispatchToWebView("pause", null)
                }

                override fun onSkipToNext() {
                    dispatchToWebView("next", null)
                }

                override fun onSkipToPrevious() {
                    dispatchToWebView("prev", null)
                }

                override fun onSeekTo(pos: Long) {
                    dispatchToWebView("seek", pos.coerceAtLeast(0L) / 1000.0)
                }

                override fun onStop() {
                    dispatchToWebView("stop", null)
                    stopPlaybackSelf()
                }
            })
            isActive = true
        }

        val noisyFilter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
        ContextCompat.registerReceiver(
            this,
            becomingNoisyReceiver,
            noisyFilter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        noisyReceiverRegistered = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_UPDATE -> {
                currentTitle = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: "AetherMusic"
                currentArtist = intent.getStringExtra(EXTRA_ARTIST) ?: ""
                currentAlbum = intent.getStringExtra(EXTRA_ALBUM)?.takeIf { it.isNotBlank() } ?: "AetherMusic"
                val nextCoverUrl = intent.getStringExtra(EXTRA_COVER_URL) ?: ""
                currentDurationMs = intent.getLongExtra(EXTRA_DURATION_MS, 0L).coerceAtLeast(0L)
                currentPositionMs = intent.getLongExtra(EXTRA_POSITION_MS, 0L).coerceAtLeast(0L)
                currentPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, false)
                isCurrentlyPlaying = currentPlaying

                if (currentPlaying) {
                    requestAudioFocus()
                    acquireLocks()
                } else {
                    releaseLocks()
                }

                if (nextCoverUrl != currentCoverUrl) {
                    currentCoverUrl = nextCoverUrl
                    if (nextCoverUrl.isBlank()) {
                        currentArtwork = null
                        lastLoadedArtworkUrl = ""
                    } else if (nextCoverUrl != lastLoadedArtworkUrl) {
                        fetchArtworkAsync(nextCoverUrl)
                    }
                }

                updateSessionAndNotification()
            }

            ACTION_CMD_PLAY_PAUSE -> dispatchToWebView("toggle", null)
            ACTION_CMD_PREV -> dispatchToWebView("prev", null)
            ACTION_CMD_NEXT -> dispatchToWebView("next", null)
            ACTION_CMD_CLOSE -> {
                dispatchToWebView("stop", null)
                stopPlaybackSelf()
            }
            ACTION_STOP -> stopPlaybackSelf()
        }
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!currentPlaying) {
            stopPlaybackSelf()
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        serviceActive = false
        isCurrentlyPlaying = false
        releaseLocks()
        abandonAudioFocus()
        if (noisyReceiverRegistered) {
            try {
                unregisterReceiver(becomingNoisyReceiver)
            } catch (_: Throwable) {
            }
            noisyReceiverRegistered = false
        }
        try {
            mediaSession.isActive = false
            mediaSession.release()
        } catch (_: Throwable) {
        }
        artworkExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun stopPlaybackSelf() {
        currentPlaying = false
        isCurrentlyPlaying = false
        releaseLocks()
        abandonAudioFocus()
        if (isForegroundStarted) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                } else {
                    @Suppress("DEPRECATION")
                    stopForeground(true)
                }
            } catch (_: Throwable) {
            }
            isForegroundStarted = false
        }
        notificationManager.cancel(NOTIFICATION_ID)
        stopSelf()
    }

    private fun dispatchToWebView(action: String, value: Double?) {
        mainHandler.post {
            actionDispatcher?.invoke(action, value)
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "音樂播放控制",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "AetherMusic 背景音樂播放與鎖屏媒體控制"
                setShowBadge(false)
                setSound(null, null)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
            notificationManager.createNotificationChannel(channel)
        }
    }

    private fun updateSessionAndNotification() {
        val metadataBuilder = MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, currentAlbum)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, currentDurationMs)

        currentArtwork?.let { bmp ->
            metadataBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, bmp)
            metadataBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, bmp)
        }
        mediaSession.setMetadata(metadataBuilder.build())

        val actions = PlaybackStateCompat.ACTION_PLAY or
            PlaybackStateCompat.ACTION_PAUSE or
            PlaybackStateCompat.ACTION_PLAY_PAUSE or
            PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
            PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
            PlaybackStateCompat.ACTION_SEEK_TO or
            PlaybackStateCompat.ACTION_STOP

        val stateCode = if (currentPlaying) {
            PlaybackStateCompat.STATE_PLAYING
        } else {
            PlaybackStateCompat.STATE_PAUSED
        }

        val playbackState = PlaybackStateCompat.Builder()
            .setActions(actions)
            .setState(stateCode, currentPositionMs, if (currentPlaying) 1.0f else 0.0f)
            .build()
        mediaSession.setPlaybackState(playbackState)

        val notification = buildNotification()
        if (currentPlaying) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    )
                } else {
                    startForeground(NOTIFICATION_ID, notification)
                }
                isForegroundStarted = true
            } catch (_: Throwable) {
                notificationManager.notify(NOTIFICATION_ID, notification)
            }
        } else {
            if (isForegroundStarted) {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        stopForeground(STOP_FOREGROUND_DETACH)
                    } else {
                        @Suppress("DEPRECATION")
                        stopForeground(false)
                    }
                } catch (_: Throwable) {
                }
                isForegroundStarted = false
            }
            notificationManager.notify(NOTIFICATION_ID, notification)
        }
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPendingIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val prevIntent = servicePendingIntent(ACTION_CMD_PREV, 1)
        val playPauseIntent = servicePendingIntent(ACTION_CMD_PLAY_PAUSE, 2)
        val nextIntent = servicePendingIntent(ACTION_CMD_NEXT, 3)
        val deleteIntent = servicePendingIntent(ACTION_CMD_CLOSE, 4)

        val playPauseIcon = if (currentPlaying) R.drawable.ic_media_pause else R.drawable.ic_media_play
        val playPauseLabel = if (currentPlaying) "暫停" else "播放"

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_media_music_note)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist.ifBlank { currentAlbum })
            .setSubText(currentAlbum)
            .setLargeIcon(currentArtwork)
            .setContentIntent(contentPendingIntent)
            .setDeleteIntent(deleteIntent)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setColor(ContextCompat.getColor(this, R.color.aether_accent))
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setOngoing(currentPlaying)
            .addAction(NotificationCompat.Action(R.drawable.ic_media_prev, "上一首", prevIntent))
            .addAction(NotificationCompat.Action(playPauseIcon, playPauseLabel, playPauseIntent))
            .addAction(NotificationCompat.Action(R.drawable.ic_media_next, "下一首", nextIntent))
            .setStyle(
                MediaStyle()
                    .setMediaSession(mediaSession.sessionToken)
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .build()
    }

    private fun servicePendingIntent(action: String, requestCode: Int): PendingIntent {
        val intent = Intent(this, MediaPlaybackService::class.java).apply {
            this.action = action
        }
        return PendingIntent.getService(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun fetchArtworkAsync(urlStr: String) {
        if (!urlStr.startsWith("http://") && !urlStr.startsWith("https://")) return
        artworkExecutor.execute {
            val bitmap = downloadScaledBitmap(urlStr, 512)
            if (bitmap != null && urlStr == currentCoverUrl) {
                mainHandler.post {
                    if (urlStr == currentCoverUrl) {
                        currentArtwork = bitmap
                        lastLoadedArtworkUrl = urlStr
                        updateSessionAndNotification()
                    }
                }
            }
        }
    }

    private fun downloadScaledBitmap(urlStr: String, maxSize: Int): Bitmap? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = 6000
                readTimeout = 6000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "AetherMusic/Android")
            }
            if (conn.responseCode !in 200..299) return null
            val bytes = conn.inputStream.use { it.readBytes() }
            if (bytes.isEmpty()) return null

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sampleSize = 1
            while (bounds.outWidth / sampleSize > maxSize || bounds.outHeight / sampleSize > maxSize) {
                sampleSize *= 2
            }
            val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOpts)
        } catch (_: Throwable) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    private fun requestAudioFocus() {
        if (hasAudioFocus) return
        val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build()
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attrs)
                .setAcceptsDelayedFocusGain(true)
                .setOnAudioFocusChangeListener(audioFocusChangeListener)
                .build()
            audioFocusRequest = req
            audioManager.requestAudioFocus(req)
        } else {
            @Suppress("DEPRECATION")
            audioManager.requestAudioFocus(
                audioFocusChangeListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN
            )
        }
        hasAudioFocus = (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED)
    }

    private fun abandonAudioFocus() {
        if (!hasAudioFocus) return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
            } else {
                @Suppress("DEPRECATION")
                audioManager.abandonAudioFocus(audioFocusChangeListener)
            }
        } catch (_: Throwable) {
        }
        hasAudioFocus = false
        resumeOnFocusGain = false
    }

    private fun acquireLocks() {
        try {
            if (wakeLock == null) {
                val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AetherMusic::AudioPlayback").apply {
                    setReferenceCounted(false)
                }
            }
            if (wakeLock?.isHeld != true) {
                wakeLock?.acquire(4 * 60 * 60 * 1000L)
            }
        } catch (_: Throwable) {
        }

        try {
            if (wifiLock == null) {
                val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
                val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                } else {
                    @Suppress("DEPRECATION")
                    WifiManager.WIFI_MODE_FULL_HIGH_PERF
                }
                wifiLock = wm.createWifiLock(mode, "AetherMusic::AudioStream").apply {
                    setReferenceCounted(false)
                }
            }
            if (wifiLock?.isHeld != true) {
                wifiLock?.acquire()
            }
        } catch (_: Throwable) {
        }
    }

    private fun releaseLocks() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Throwable) {
        }
        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Throwable) {
        }
    }
}
