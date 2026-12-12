package uz.foog.pro;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * foogpro APK: o'yinni to'g'ridan-to'g'ri https://foog.uz/foogpro/ dan ochadi,
 * shuning uchun serverdagi o'yin yangilansa, ilova ham darrov eng yangi versiyani ko'rsatadi.
 * Internet bo'lmasa — assets/offline.html ("Qayta urinish").
 * Birinchi ishga tushganda eski APK (v1.1, o'yin file:// dan ochilgan) saqlagan o'yinni
 * assets/migrate.html orqali o'qib, yangi sahifaga bir marta ko'chiradi.
 * Telefon tik ham, yotiq ham bo'lishi mumkin (AndroidManifest: screenOrientation="fullUser").
 */
public class MainActivity extends Activity {
    static final String HOME = "https://foog.uz/foogpro/";
    static final String ASSET = "file:///android_asset/";
    private WebView web;
    private SharedPreferences prefs;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        prefs = getSharedPreferences("foogpro", MODE_PRIVATE);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        // O'yin APK ichida ekanini va versiyasini shu orqali biladi (yangi versiya tugmasi uchun)
        s.setUserAgentString(s.getUserAgentString() + " foogproAPK/" + versionCode());
        web.addJavascriptInterface(new Bridge(), "FoogApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient());
        web.setDownloadListener(new DownloadListener() {
            public void onDownloadStart(String url, String ua, String cd, String mime, long len) { openOut(url); }
        });
        web.setBackgroundColor(0xFF1D2433);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(web);
        hideBars();
        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else if (!prefs.getBoolean("migrated", false)) web.loadUrl(ASSET + "migrate.html");
        else web.loadUrl(HOME);
    }

    int versionCode() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; }
        catch (Exception e) { return 0; }
    }

    static boolean ours(String url) {
        if (url == null) return false;
        if (url.startsWith(ASSET)) return true;
        if (!url.startsWith(HOME) && !url.equals("https://foog.uz/foogpro")) return false;
        String path = url.split("[?#]")[0];
        return !path.endsWith(".apk");
    }

    void openOut(String url) {
        if (url == null) return;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException e) { /* ochadigan ilova yo'q */ }
    }

    class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, String url) {
            if (ours(url)) return false;
            openOut(url); // Telegram, brauzer, APK yuklash — telefonning o'z ilovasida
            return true;
        }

        @Override
        public void onReceivedError(WebView v, int code, String desc, String url) {
            if (url != null && url.startsWith(HOME)) v.loadUrl(ASSET + "offline.html");
        }
    }

    /** Sahifadagi JavaScript uchun: window.FoogApp.* — faqat o'z sahifalarimiz ochiladi (boshqalari tashqarida). */
    class Bridge {
        @JavascriptInterface public int version() { return versionCode(); }

        @JavascriptInterface public void open(String url) {
            if (url != null && (url.startsWith("https://") || url.startsWith("tg://"))) openOut(url);
        }

        /** migrate.html: eski APK dagi saqlangan o'yin (yoki bo'sh) */
        @JavascriptInterface public void legacy(String json) {
            SharedPreferences.Editor e = prefs.edit().putBoolean("migrated", true);
            if (json != null && json.length() > 2 && json.length() < 2000000) e.putString("legacy", json);
            e.apply();
            runOnUiThread(new Runnable() { public void run() { web.loadUrl(HOME); } });
        }

        /** o'yin: yangi sahifada saqlangan o'yin bo'lmasa, eskisini bir marta oladi */
        @JavascriptInterface public String takeLegacy() {
            String s = prefs.getString("legacy", "");
            if (s.length() > 0) prefs.edit().remove("legacy").apply();
            return s;
        }

        /** offline.html: "Qayta urinish" */
        @JavascriptInterface public void retry() {
            runOnUiThread(new Runnable() { public void run() { web.loadUrl(HOME); } });
        }
    }

    private void hideBars() {
        View d = getWindow().getDecorView();
        d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideBars();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); hideBars(); }

    @Override
    public void onBackPressed() {
        new AlertDialog.Builder(this)
            .setMessage("foogpro'dan chiqasizmi? O'yin saqlangan.")
            .setPositiveButton("Chiqish", new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface dlg, int w) { finish(); }
            })
            .setNegativeButton("Qolish", null)
            .show();
    }
}
