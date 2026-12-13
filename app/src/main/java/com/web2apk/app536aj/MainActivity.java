package com.web2apk.app536aj;
import android.Manifest;import android.app.*;import android.content.*;import android.content.pm.PackageManager;
import android.net.Uri;import android.os.*;import android.graphics.Bitmap;
import android.view.*;import android.webkit.*;import android.widget.*;
public class MainActivity extends Activity{
  static final boolean CAM=false,LOC=false,NOT=false,DL=false,FIL=false;
  WebView w;View cv;WebChromeClient.CustomViewCallback cb;FrameLayout root;ProgressBar pb;float y0;
  ValueCallback<Uri[]> fcb;PermissionRequest pend;GeolocationPermissions.Callback gcb;String gorig;
  boolean has(String p){return Build.VERSION.SDK_INT<23||checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED;}
  void ask(int code,String... p){if(Build.VERSION.SDK_INT>=23)requestPermissions(p,code);}
  public class Bridge{
    @JavascriptInterface public void notify(String t,String b){
      NotificationManager m=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);
      Notification.Builder n;
      if(Build.VERSION.SDK_INT>=26){m.createNotificationChannel(new NotificationChannel("w2a","Notifications",NotificationManager.IMPORTANCE_DEFAULT));n=new Notification.Builder(MainActivity.this,"w2a");}
      else n=new Notification.Builder(MainActivity.this);
      n.setContentTitle(t).setContentText(b).setSmallIcon(getApplicationInfo().icon).setAutoCancel(true);
      n.setContentIntent(PendingIntent.getActivity(MainActivity.this,0,new Intent(MainActivity.this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE));
      m.notify((int)System.currentTimeMillis(),n.build());
    }
  }
  void inj(){if(NOT)w.evaluateJavascript("window.Notification=function(t,o){AndroidApp.notify(String(t),(o&&o.body)?String(o.body):'')};Notification.permission='granted';Notification.requestPermission=function(c){if(c)c('granted');return Promise.resolve('granted')}",null);}
  @Override protected void onCreate(Bundle b){
    super.onCreate(b);
    if(true)getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN,WindowManager.LayoutParams.FLAG_FULLSCREEN);
    root=new FrameLayout(this);w=new WebView(this);root.addView(w);
    pb=new ProgressBar(this);root.addView(pb,new FrameLayout.LayoutParams(-2,-2,Gravity.CENTER));
    setContentView(root);
    if(NOT&&Build.VERSION.SDK_INT>=33&&!has("android.permission.POST_NOTIFICATIONS"))ask(5,"android.permission.POST_NOTIFICATIONS");
    if(DL&&Build.VERSION.SDK_INT<=28&&!has(Manifest.permission.WRITE_EXTERNAL_STORAGE))ask(4,Manifest.permission.WRITE_EXTERNAL_STORAGE);
    WebSettings s=w.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);s.setAllowFileAccess(true);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
    if(LOC)s.setGeolocationEnabled(true);
    if(NOT)w.addJavascriptInterface(new Bridge(),"AndroidApp");
    if(DL)w.setDownloadListener((u,ua,cd,mt,len)->{
      try{
        DownloadManager.Request q=new DownloadManager.Request(Uri.parse(u));
        q.setMimeType(mt);
        String ck=CookieManager.getInstance().getCookie(u);
        if(ck!=null)q.addRequestHeader("cookie",ck);
        q.addRequestHeader("User-Agent",ua);
        q.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        q.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,URLUtil.guessFileName(u,cd,mt));
        ((DownloadManager)getSystemService(DOWNLOAD_SERVICE)).enqueue(q);
        Toast.makeText(this,"Downloading...",Toast.LENGTH_SHORT).show();
      }catch(Exception e){try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(u)));}catch(Exception e2){}}
    });
    w.setWebViewClient(new WebViewClient(){
      @Override public void onPageStarted(WebView v,String u,Bitmap f){pb.setVisibility(View.VISIBLE);inj();}
      @Override public void onPageFinished(WebView v,String u){pb.setVisibility(View.GONE);inj();}
      @Override public boolean shouldOverrideUrlLoading(WebView v,String u){
        if(u.startsWith("http")||u.startsWith("file:")||u.startsWith("about:"))return false;
        try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(u)));}catch(Exception e){}
        return true;
      }
    });
    w.setWebChromeClient(new WebChromeClient(){
      @Override public void onShowCustomView(View v,CustomViewCallback c){cv=v;cb=c;setContentView(v);}
      @Override public void onHideCustomView(){setContentView(root);if(cb!=null)cb.onCustomViewHidden();cv=null;}
      @Override public void onPermissionRequest(final PermissionRequest r){runOnUiThread(()->{
        if(!CAM){r.deny();return;}
        String[] rs=r.getResources();java.util.ArrayList<String> need=new java.util.ArrayList<>();
        for(String x:rs){
          if(x.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE)&&!has(Manifest.permission.CAMERA))need.add(Manifest.permission.CAMERA);
          else if(x.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE)&&!has(Manifest.permission.RECORD_AUDIO))need.add(Manifest.permission.RECORD_AUDIO);
        }
        if(need.isEmpty())r.grant(rs);else{pend=r;ask(2,need.toArray(new String[0]));}
      });}
      @Override public void onGeolocationPermissionsShowPrompt(String o,GeolocationPermissions.Callback c){
        if(!LOC){c.invoke(o,false,false);return;}
        if(has(Manifest.permission.ACCESS_FINE_LOCATION))c.invoke(o,true,false);
        else{gorig=o;gcb=c;ask(3,Manifest.permission.ACCESS_FINE_LOCATION);}
      }
      @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> c,FileChooserParams p){
        if(!FIL)return false;
        if(fcb!=null)fcb.onReceiveValue(null);
        fcb=c;
        try{startActivityForResult(p.createIntent(),1);}catch(Exception e){fcb=null;return false;}
        return true;
      }
    });
    w.setOnTouchListener((v,e)->{
      if(e.getAction()==MotionEvent.ACTION_DOWN)y0=e.getY();
      if(e.getAction()==MotionEvent.ACTION_UP&&w.getScrollY()==0&&e.getY()-y0>300)w.reload();
      return false;
    });
    w.loadUrl("file:///android_asset/www/index.html");
  }
  @Override protected void onActivityResult(int rq,int rs,Intent d){
    if(rq==1&&fcb!=null){fcb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(rs,d));fcb=null;}
  }
  @Override public void onRequestPermissionsResult(int rq,String[] p,int[] g){
    boolean all=g.length>0;for(int x:g)if(x!=PackageManager.PERMISSION_GRANTED)all=false;
    if(rq==2&&pend!=null){if(all)pend.grant(pend.getResources());else pend.deny();pend=null;}
    if(rq==3&&gcb!=null){gcb.invoke(gorig,all,false);gcb=null;}
  }
  @Override public void onBackPressed(){
    if(cv!=null){w.getWebChromeClient().onHideCustomView();}
    else if(w.canGoBack())w.goBack();else super.onBackPressed();
  }
}
