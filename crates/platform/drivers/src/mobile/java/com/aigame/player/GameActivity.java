package com.aigame.player;

import android.app.NativeActivity;
import android.app.Dialog;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.graphics.Typeface;
import android.view.WindowManager;
import android.view.MotionEvent;
import java.io.InputStream;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.BaseInputConnection;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputConnectionWrapper;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;

/** OS adapter only: no project, World, audio mixer or persistence code. */
public final class GameActivity extends NativeActivity {
    private volatile boolean ready;
    private Dialog startup;
    private LoadingLandscape loading;
    private boolean finishPosted;
    private int destinationGeneration, destinationDone, destinationTotal;
    private boolean destinationPending;
    // A separate application window can paint over NativeActivity's owned surface.
    // It keeps the native surface visible and renderable throughout admission.
    private void showStartup() {
        try (InputStream asset=getAssets().open("game/startup-region.json")) { /* Opted in by the signed package. */ }
        catch (java.io.IOException absent) { return; }
        String label=getApplicationInfo().loadLabel(getPackageManager()).toString();
        loading=new LoadingLandscape(this,label);
        startup=new Dialog(this,android.R.style.Theme_Material_NoActionBar_Fullscreen);
        Window window=startup.getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_FULLSCREEN
            | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN);
        window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        startup.setCancelable(false);
        startup.setContentView(loading);
        startup.show();
        window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);
        android.util.Log.i("GameStartup","cover-shown");
    }
    public void startupFrame(int done,int total,int far) {
        runOnUiThread(()->{
            if(startup==null || finishPosted || isFinishing() || isDestroyed())return;
            loading.progress(done,total);
            if(done==total && total>0) {
                finishPosted=true;
                loading.postOnAnimation(()->{
                    if(startup==null || isFinishing() || isDestroyed())return;
                    startup.dismiss();startup=null;
                    android.util.Log.i("GameStartup","presented local="+done+"/"+total+" background="+far);
                    emit(10,"");
                });
            }
        });
    }
    public void destinationFrame(int done,int total,boolean presented) {
        runOnUiThread(()->{
            if (isFinishing() || isDestroyed()) return;
            if (presented) {
                destinationGeneration++;
                destinationPending=false;
                if (startup!=null && finishPosted) {startup.dismiss();startup=null;}
                android.util.Log.i("GameStartup","destination-presented local="+done+"/"+total);
                return;
            }
            destinationDone=done;
            destinationTotal=total;
            if (destinationPending) {
                if (startup!=null) loading.progress(done,total);
                return;
            }
            destinationPending=true;
            int generation=++destinationGeneration;
            android.util.Log.i("GameStartup","destination-wait local="+done+"/"+total);
            new Handler(Looper.getMainLooper()).postDelayed(()->{
                if (generation!=destinationGeneration || startup!=null || isFinishing() || isDestroyed()) return;
                showStartup();
                if (loading!=null) loading.progress(destinationDone,destinationTotal);
            },180);
        });
    }
    public void startupFailed() {
        runOnUiThread(()->{if(loading!=null && startup!=null)loading.fail();});
    }
    private static final class LoadingLandscape extends View {
        private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final String title;
        private final Drawable landscape;
        private int done=-1,total;
        private boolean failed;
        LoadingLandscape(Context context,String title){super(context);this.title=title;landscape=context.getDrawable(context.getResources().getIdentifier("startup_landscape","drawable",context.getPackageName()));setContentDescription(title+"，正在加载");}
        void progress(int value,int count){if(done!=value||total!=count){done=value;total=count;invalidate();}}
        void fail(){failed=true;setContentDescription("场景加载失败");invalidate();}
        @Override public boolean onTouchEvent(MotionEvent e){return true;}
        @Override protected void onDraw(Canvas c){
            landscape.setBounds(0,0,getWidth(),getHeight());landscape.draw(c);
            float u=Math.min(getHeight()/500f,getWidth()/790f),x=getWidth()*.065f,y=getHeight()*.772f;
            paint.setTypeface(Typeface.create("serif",Typeface.NORMAL));paint.setTextSize(43*u);paint.setColor(0xfff4efda);c.drawText(title,x,y,paint);
            paint.setTypeface(Typeface.create("sans-serif",Typeface.NORMAL));paint.setTextSize(17*u);
            boolean zh=java.util.Locale.getDefault().getLanguage().equals("zh")||title.matches(".*[\u3400-\u9fff].*");
            String message=failed?(zh?"场景加载失败，请重新打开游戏":"Scene loading failed. Reopen the game."):(done<0?(zh?"正在打开场景…":"Opening the scene…"):(zh?"正在准备附近的景物…":"Preparing the surrounding landscape…"));
            paint.setColor(0xffc8dbcd);c.drawText(message,x,y+35*u,paint);
            float barY=y+55*u,w=getWidth()*.40f;
            paint.setColor(0xff497167);c.drawRect(x,barY,x+w,barY+3*u,paint);
            if(total>0){paint.setColor(0xffe8ce88);c.drawRect(x,barY,x+w*done/total,barY+3*u,paint);}
        }
    }
    private boolean foreground, textEnabled, changingText;
    private boolean immersiveGame;
    private long textGeneration;
    private EditText editor;
    private AudioFocusRequest audioFocus;
    private AudioManager audio;
    private static native void nativeEvent(int kind,long generation,String text);
    /** Deliver a local speech playback meter to the project's declared input binding. */
    public void setSpeechOutputLevel(int level) {
        if (level < 0 || level > 255) throw new IllegalArgumentException("Speech output level outside byte range");
        if (ready) nativeEvent(11, level, "");
    }
    /** Viseme codes: quiet, lips together, relaxed, spread, rounded, open. */
    public void setSpeechOutput(int level, int viseme) {
        if (level < 0 || level > 255 || viseme < 0 || viseme > 5)
            throw new IllegalArgumentException("Invalid speech sample");
        if (ready) nativeEvent(12, (viseme << 8) | level, "");
    }
    private void emit(int kind,String text) { if(ready) nativeEvent(kind,textGeneration,text); }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            ActivityInfo info = getPackageManager().getActivityInfo(getComponentName(), 0);
            immersiveGame = (info.flags & ActivityInfo.FLAG_IMMERSIVE) != 0;
        } catch (PackageManager.NameNotFoundException e) {
            android.util.Log.w("GameActivity", "Could not read activity display settings", e);
        }
        showStartup();
        audio=(AudioManager)getSystemService(Context.AUDIO_SERVICE);
        hideGameSystemBars();
    }
    private void createTextEditor() {
        // The IME bridge is a 1px input target and needs no themed background.
        editor=new EditText(this,null,0) {
            @Override public InputConnection onCreateInputConnection(EditorInfo info) {
                InputConnection base=super.onCreateInputConnection(info);
                return new InputConnectionWrapper(base,false) {
                    @Override public boolean setComposingText(CharSequence text,int cursor) {
                        if(textEnabled)emit(5,text.toString());
                        changingText=true;try{return super.setComposingText(text,cursor);}finally{changingText=false;}
                    }
                    @Override public boolean commitText(CharSequence text,int cursor) {
                        if(textEnabled)emit(6,text.toString());
                        changingText=true;try{super.finishComposingText();getText().clear();return true;}finally{changingText=false;}
                    }
                    @Override public boolean finishComposingText() {
                        if(textEnabled && getText().length()>0)emit(6,getText().toString());
                        changingText=true;try{boolean result=super.finishComposingText();getText().clear();return result;}finally{changingText=false;}
                    }
                    @Override public boolean deleteSurroundingText(int before,int after) {
                        if(textEnabled && getText().length()==0 && before==1 && after==0) {emit(7,"");return true;}
                        return super.deleteSurroundingText(before,after);
                    }
                    @Override public boolean sendKeyEvent(KeyEvent event) {
                        if(textEnabled && event.getKeyCode()==KeyEvent.KEYCODE_DEL && getText().length()==0) {
                            if(event.getAction()==KeyEvent.ACTION_DOWN)emit(7,"");return true;
                        }
                        return super.sendKeyEvent(event);
                    }
                };
            }
        };
        editor.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        editor.setSingleLine(true);
        editor.setOnFocusChangeListener((view,focused)->{if(!focused)emit(9,"");});
        editor.setAlpha(0.01f);
        editor.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s,int start,int count,int after) {}
            public void onTextChanged(CharSequence s,int start,int before,int count) {}
            public void afterTextChanged(Editable text) {
                if(changingText || !textEnabled)return;
                int start=BaseInputConnection.getComposingSpanStart(text),end=BaseInputConnection.getComposingSpanEnd(text);
                if(start>=0 && end>=start)emit(5,text.subSequence(start,end).toString());
                else if(text.length()>0) {
                    emit(6,text.toString());changingText=true;text.clear();changingText=false;
                } else emit(5,"");
            }
        });
        addContentView(editor,new ViewGroup.LayoutParams(1,1));
    }
    private void hideGameSystemBars() {
        if (!immersiveGame || textEnabled) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            SystemBarsApi30.hide(getWindow());
        } else {
            View decor = getWindow().getDecorView();
            decor.setSystemUiVisibility(decor.getSystemUiVisibility()
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }
    // Keep API 30 types out of the class verified when older devices launch the game.
    private static final class SystemBarsApi30 {
        static void hide(Window window) {
            WindowInsetsController insets = window.getInsetsController();
            if (insets != null) {
                insets.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                insets.hide(WindowInsets.Type.systemBars());
            }
        }
    }
    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideGameSystemBars();
    }
    public void engineReady() { runOnUiThread(()->{ready=true;emit(foreground?1:2,"");}); }
    public void setTextInput(boolean enabled,long generation) {
        runOnUiThread(()->{
            if(textEnabled==enabled && textGeneration==generation)return;
            textGeneration=generation;textEnabled=enabled;
            if(editor==null) {
                if(!enabled) {hideGameSystemBars();return;}
                createTextEditor();
            }
            changingText=true;try {editor.setText("");} finally {changingText=false;}
            InputMethodManager input=(InputMethodManager)getSystemService(Context.INPUT_METHOD_SERVICE);
            if(enabled) {if(editor.requestFocus())emit(8,"");input.showSoftInput(editor,InputMethodManager.SHOW_IMPLICIT);}
            else {input.hideSoftInputFromWindow(editor.getWindowToken(),0);editor.clearFocus();hideGameSystemBars();}
        });
    }
    public synchronized boolean setAudioEnabled(boolean enabled) {
        if(audio==null)audio=(AudioManager)getSystemService(Context.AUDIO_SERVICE);
        if(!enabled) {if(audioFocus!=null)audio.abandonAudioFocusRequest(audioFocus);audioFocus=null;return true;}
        if(audioFocus!=null)return true;
        AudioFocusRequest request=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setAcceptsDelayedFocusGain(false)
            .setOnAudioFocusChangeListener(change->{if(change==AudioManager.AUDIOFOCUS_GAIN)emit(4,"");else if(change<0)emit(3,"");},new Handler(Looper.getMainLooper())).build();
        if(audio.requestAudioFocus(request)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED)return false;
        audioFocus=request;return true;
    }
    @Override protected void onResume() {super.onResume();foreground=true;emit(1,"");}
    @Override protected void onPause() {foreground=false;emit(2,"");super.onPause();}
    @Override protected void onDestroy() {ready=false;if(startup!=null){startup.dismiss();startup=null;}setAudioEnabled(false);super.onDestroy();}
}
