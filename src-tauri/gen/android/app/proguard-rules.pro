# Keep AetherMusic WebView JavaScriptInterface bridge and MediaPlaybackService intact under R8
-keepattributes JavascriptInterface,Annotation,Signature,InnerClasses,EnclosingMethod

-keepclassmembers class com.hankyleisplay.aethermusic.MainActivity$AndroidMediaJsBridge {
    @android.webkit.JavascriptInterface <methods>;
    public *;
}

-keep class com.hankyleisplay.aethermusic.MainActivity { *; }
-keep class com.hankyleisplay.aethermusic.MainActivity$AndroidMediaJsBridge { *; }
-keep class com.hankyleisplay.aethermusic.MediaPlaybackService { *; }
-keep class com.hankyleisplay.aethermusic.MediaPlaybackService$* { *; }

# Keep AndroidX MediaSessionCompat / NotificationCompat MediaStyle reflection
-keep class androidx.media.** { *; }
-keep class android.support.v4.media.** { *; }